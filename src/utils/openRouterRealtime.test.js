const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
    TRANSCRIPTION_MODELS,
    transcriptionModelById,
    languageCodeOf,
    buildRealtimeConnectUrl,
    isFatalRealtimeClose,
    connectOpenRouterRealtime,
} = require('./openRouterRealtime');

class FakeSocket extends EventEmitter {
    constructor(url, options) {
        super();
        this.url = url;
        this.options = options;
        this.readyState = 1;
        this.bufferedAmount = 0;
        this.sent = [];
        this.closed = false;
    }

    send(data) {
        this.sent.push(JSON.parse(data));
    }

    close() {
        this.closed = true;
        this.readyState = 3;
    }
}

test('defaults to ElevenLabs Scribe v3 Live and falls back cleanly on unknown model ids', () => {
    assert.equal(TRANSCRIPTION_MODELS[0].id, 'elevenlabs/scribe-v3-live');
    assert.equal(transcriptionModelById(undefined).id, 'elevenlabs/scribe-v3-live');
    assert.equal(transcriptionModelById('retired/model').id, 'elevenlabs/scribe-v3-live');
    assert.equal(transcriptionModelById('elevenlabs/scribe-v2-realtime').protocol, 'scribe');
    assert.equal(transcriptionModelById('qwen/qwen-audio-3.1-realtime-flash').protocol, 'openai-realtime');
});

test('builds Scribe URL with pcm_16000, language code, and VAD threshold, and minimal URL for Qwen', () => {
    const scribeUrl = new URL(
        buildRealtimeConnectUrl({
            model: transcriptionModelById('elevenlabs/scribe-v3-live'),
            language: 'en-IN',
            vadPreset: 'fast',
        })
    );
    assert.equal(scribeUrl.searchParams.get('model'), 'elevenlabs/scribe-v3-live');
    assert.equal(scribeUrl.searchParams.get('audio_format'), 'pcm_16000');
    assert.equal(scribeUrl.searchParams.get('language_code'), 'en');
    assert.equal(scribeUrl.searchParams.get('commit_strategy'), 'vad');
    assert.equal(scribeUrl.searchParams.get('vad_silence_threshold_secs'), '0.6');
    assert.equal(languageCodeOf('cmn-CN'), 'zh');

    const qwenUrl = new URL(
        buildRealtimeConnectUrl({
            model: transcriptionModelById('qwen/qwen-audio-3.1-realtime-flash'),
            language: 'en-US',
            vadPreset: 'patient',
        })
    );
    assert.equal(qwenUrl.searchParams.get('model'), 'qwen/qwen-audio-3.1-realtime-flash');
    assert.equal(qwenUrl.searchParams.get('audio_format'), null);
});

test('Scribe session emits partials and committed transcripts and sends input_audio_chunk frames', async () => {
    let createdSocket;
    class StubSocket extends FakeSocket {
        constructor(url, options) {
            super(url, options);
            createdSocket = this;
            queueMicrotask(() => {
                this.emit('open');
                this.emit('message', Buffer.from(JSON.stringify({ message_type: 'session_started' })));
            });
        }
    }

    const partials = [];
    const transcripts = [];
    const transport = await connectOpenRouterRealtime({
        apiKey: 'or-key',
        modelId: 'elevenlabs/scribe-v3-live',
        callbacks: {
            onPartial: t => partials.push(t),
            onTranscript: t => transcripts.push(t),
        },
        WebSocketImpl: StubSocket,
    });

    assert.equal(createdSocket.options.headers.Authorization, 'Bearer or-key');
    transport.sendPcm16k(Buffer.from([1, 2, 3, 4]));
    assert.deepEqual(createdSocket.sent[0], {
        message_type: 'input_audio_chunk',
        audio_base_64: Buffer.from([1, 2, 3, 4]).toString('base64'),
        commit: false,
        sample_rate: 16000,
    });

    createdSocket.emit('message', Buffer.from(JSON.stringify({ message_type: 'partial_transcript', text: 'What is' })));
    createdSocket.emit('message', Buffer.from(JSON.stringify({ message_type: 'committed_transcript', text: 'What is a pod?' })));
    assert.deepEqual(partials, ['What is']);
    assert.deepEqual(transcripts, ['What is a pod?']);
    transport.close();
});

test('Qwen session deletes user and assistant items after each turn to prevent quadratic re-billing', async () => {
    let createdSocket;
    class StubSocket extends FakeSocket {
        constructor(url, options) {
            super(url, options);
            createdSocket = this;
            queueMicrotask(() => {
                this.emit('open');
                this.emit('message', Buffer.from(JSON.stringify({ type: 'session.updated' })));
            });
        }
    }

    const transcripts = [];
    const costs = [];
    const transport = await connectOpenRouterRealtime({
        apiKey: 'or-key',
        modelId: 'qwen/qwen-audio-3.1-realtime-flash',
        callbacks: {
            onTranscript: t => transcripts.push(t),
            onCost: c => costs.push(c),
        },
        WebSocketImpl: StubSocket,
    });

    assert.equal(createdSocket.sent[0].type, 'session.update');
    assert.deepEqual(createdSocket.sent[0].session.output_modalities, ['text']);
    transport.sendPcm16k(Buffer.from([5, 6]));
    assert.equal(createdSocket.sent[1].type, 'input_audio_buffer.append');

    createdSocket.emit(
        'message',
        Buffer.from(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'u1', transcript: 'Hello there' }))
    );
    createdSocket.emit(
        'message',
        Buffer.from(JSON.stringify({ type: 'response.done', response: { output: [{ id: 'a1' }] } }))
    );
    createdSocket.emit('message', Buffer.from(JSON.stringify({ type: 'openrouter.session.cost', cost_dollars: 0.00012 })));

    assert.deepEqual(transcripts, ['Hello there']);
    assert.deepEqual(costs, [0.00012]);
    assert.deepEqual(
        createdSocket.sent.filter(m => m.type === 'conversation.item.delete').map(m => m.item_id),
        ['u1', 'a1']
    );
    transport.close();
});

test('retries transient HTTP 503 on connect and classifies fatal closes accurately', async () => {
    let attempts = 0;
    class FlakySocket extends FakeSocket {
        constructor(url, options) {
            super(url, options);
            attempts++;
            queueMicrotask(() => {
                if (attempts === 1) {
                    const res = new EventEmitter();
                    res.statusCode = 503;
                    this.emit('unexpected-response', {}, res);
                    res.emit('data', '{"error":{"message":"Realtime is temporarily unavailable."}}');
                    res.emit('end');
                } else {
                    this.emit('open');
                    this.emit('message', Buffer.from(JSON.stringify({ message_type: 'session_started' })));
                }
            });
        }
    }

    const transport = await connectOpenRouterRealtime({
        apiKey: 'or-key',
        modelId: 'elevenlabs/scribe-v3-live',
        retryDelayMs: 5,
        WebSocketImpl: FlakySocket,
    });
    assert.equal(attempts, 2);
    transport.close();

    assert.equal(isFatalRealtimeClose({ statusCode: 402 }), true);
    assert.equal(isFatalRealtimeClose({ code: 1008, reason: 'budget_exhausted' }), true);
    assert.equal(isFatalRealtimeClose({ code: 1008, reason: 'reservation_expired' }), false);
    assert.equal(isFatalRealtimeClose({ code: 1000, reason: 'max_session_duration' }), false);
});
