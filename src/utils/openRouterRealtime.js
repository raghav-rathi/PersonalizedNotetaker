const WebSocket = require('ws');

const REALTIME_ENDPOINT = 'wss://openrouter.ai/api/alpha/realtime';
const IDLE_KEEPALIVE_MS = 20000;
const SILENCE_FRAME_16K = Buffer.alloc(1280);

/** @typedef {'scribe'|'openai-realtime'} RealtimeProtocol */
/** @typedef {{id:string, label:string, protocol:RealtimeProtocol}} TranscriptionModel */
/** @typedef {{onopen?:Function, onTranscript?:(text:string) => void, onPartial?:(text:string) => void, onCost?:(costUsd:number) => void, onerror?:(error:Error) => void, onclose?:(info:{code:number, reason:string}) => void}} RealtimeCallbacks */

/** @type {TranscriptionModel[]} */
const TRANSCRIPTION_MODELS = [
    {
        id: 'elevenlabs/scribe-v3-live',
        label: 'ElevenLabs Scribe v3 Live ($0.22/hr, fastest partials)',
        protocol: 'scribe',
    },
    {
        id: 'elevenlabs/scribe-v2-realtime',
        label: 'ElevenLabs Scribe v2 Realtime ($0.22/hr, fastest commit)',
        protocol: 'scribe',
    },
    {
        id: 'qwen/qwen-audio-3.1-realtime-flash',
        label: 'Qwen Audio 3.1 Realtime Flash (~$0.01/hr, auto language)',
        protocol: 'openai-realtime',
    },
];

/** @param {string|null|undefined} id @returns {TranscriptionModel} */
function transcriptionModelById(id) {
    return TRANSCRIPTION_MODELS.find(model => model.id === id) || TRANSCRIPTION_MODELS[0];
}

/** @param {string|null|undefined} language */
function languageCodeOf(language) {
    const raw = String(language || 'en-US').trim().toLowerCase();
    if (!raw) return 'en';
    if (raw.startsWith('cmn')) return 'zh';
    return raw.split(/[-_]/)[0] || 'en';
}

/** @param {RealtimeProtocol} protocol @param {string|null|undefined} vadPreset */
function vadSilenceMs(protocol, vadPreset) {
    const patient = vadPreset === 'patient';
    if (protocol === 'openai-realtime') return patient ? 850 : 450;
    return patient ? 950 : 600;
}

/** @param {{model:TranscriptionModel, language?:string, vadPreset?:string}} options */
function buildRealtimeConnectUrl({ model, language = 'en-US', vadPreset = 'fast' }) {
    const params = new URLSearchParams({ model: model.id });
    if (model.protocol === 'scribe') {
        params.set('audio_format', 'pcm_16000');
        params.set('language_code', languageCodeOf(language));
        params.set('commit_strategy', 'vad');
        params.set('vad_silence_threshold_secs', String(vadSilenceMs('scribe', vadPreset) / 1000));
    }
    return `${REALTIME_ENDPOINT}?${params.toString()}`;
}

/** @param {{code?:number, reason?:string, statusCode?:number}} info */
function isFatalRealtimeClose({ code = 0, reason = '', statusCode = 0 } = {}) {
    if ([400, 401, 402, 403].includes(statusCode)) return true;
    const text = String(reason || '').toLowerCase();
    if (code === 1008 && !text.includes('reservation_expired') && !text.includes('rate_limited')) return true;
    return /api key|unauthorized|invalid_api_key|budget_exhausted|access_revoked|client_frame_rejected|insufficient/.test(text);
}

class OpenRouterRealtimeTransport {
    /** @param {WebSocket} socket @param {TranscriptionModel} model @param {RealtimeCallbacks} callbacks */
    constructor(socket, model, callbacks = {}) {
        this.socket = socket;
        this.model = model;
        this.callbacks = callbacks;
        this.sessionCostUsd = 0;
        this.lastSendAt = Date.now();
        this.keepaliveTimer = setInterval(() => this._sendIdleKeepalive(), IDLE_KEEPALIVE_MS);
        this.keepaliveTimer.unref?.();
    }

    get bufferedBytes() {
        return this.socket?.bufferedAmount || 0;
    }

    /** @param {Object} payload */
    sendJson(payload) {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
            throw new Error('OpenRouter Realtime socket is not open');
        }
        this.lastSendAt = Date.now();
        this.socket.send(JSON.stringify(payload));
    }

    /** @param {Buffer} pcmBuffer 16 kHz 16-bit little-endian mono PCM */
    sendPcm16k(pcmBuffer) {
        if (!pcmBuffer?.length) return;
        const audio = pcmBuffer.toString('base64');
        if (this.model.protocol === 'scribe') {
            this.sendJson({
                message_type: 'input_audio_chunk',
                audio_base_64: audio,
                commit: false,
                sample_rate: 16000,
            });
            return;
        }
        this.sendJson({ type: 'input_audio_buffer.append', audio });
    }

    _sendIdleKeepalive() {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
        if (Date.now() - this.lastSendAt < IDLE_KEEPALIVE_MS - 500) return;
        try {
            this.sendPcm16k(SILENCE_FRAME_16K);
        } catch {}
    }

    close() {
        if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
        this.keepaliveTimer = null;
        this.socket?.close();
    }
}

/** @param {{apiKey:string, model:TranscriptionModel, language?:string, vadPreset?:string, callbacks?:RealtimeCallbacks, timeoutMs?:number, WebSocketImpl?:typeof WebSocket}} options */
function connectOnce({ apiKey, model, language = 'en-US', vadPreset = 'fast', callbacks = {}, timeoutMs = 15000, WebSocketImpl = WebSocket }) {
    return new Promise((resolve, reject) => {
        const url = buildRealtimeConnectUrl({ model, language, vadPreset });
        const socket = new WebSocketImpl(url, { headers: { Authorization: `Bearer ${apiKey}` } });
        const transport = new OpenRouterRealtimeTransport(socket, model, callbacks);
        let settled = false;
        let ready = false;
        let httpStatus = 0;

        const finishReject = error => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            transport.close();
            reject(error);
        };

        const finishReady = () => {
            if (settled) return;
            settled = true;
            ready = true;
            clearTimeout(timeout);
            callbacks.onopen?.();
            resolve(transport);
        };

        const timeout = setTimeout(() => {
            const err = new Error(`OpenRouter Realtime (${model.id}) setup timed out`);
            finishReject(err);
        }, timeoutMs);

        socket.on('unexpected-response', (_req, res) => {
            httpStatus = res.statusCode || 0;
            let body = '';
            res.on('data', chunk => {
                if (body.length < 500) body += chunk;
            });
            res.on('end', () => {
                const err = /** @type {Error & {statusCode?:number}} */ (
                    new Error(`OpenRouter Realtime HTTP ${httpStatus}: ${body.trim().slice(0, 200)}`)
                );
                err.statusCode = httpStatus;
                finishReject(err);
            });
        });

        socket.on('open', () => {
            if (model.protocol === 'openai-realtime') {
                try {
                    transport.sendJson({
                        type: 'session.update',
                        session: {
                            type: 'realtime',
                            instructions: 'Reply only with a single dot: .',
                            output_modalities: ['text'],
                            audio: {
                                input: {
                                    format: { type: 'audio/pcm', rate: 16000 },
                                    turn_detection: {
                                        type: 'server_vad',
                                        silence_duration_ms: vadSilenceMs('openai-realtime', vadPreset),
                                    },
                                },
                            },
                        },
                    });
                } catch (error) {
                    finishReject(error);
                }
            }
        });

        socket.on('message', data => {
            try {
                const ev = JSON.parse(data.toString());
                if (ev.type === 'openrouter.keepalive') return;
                if (ev.type === 'openrouter.session.cost' && typeof ev.cost_dollars === 'number') {
                    transport.sessionCostUsd = ev.cost_dollars;
                    callbacks.onCost?.(ev.cost_dollars);
                    return;
                }
                if (model.protocol === 'scribe') {
                    const type = ev.message_type || ev.type || '';
                    if (type === 'session_started') {
                        finishReady();
                        return;
                    }
                    if (type === 'partial_transcript') {
                        const text = String(ev.text || '').trim();
                        if (text) callbacks.onPartial?.(text);
                        return;
                    }
                    if (type === 'committed_transcript' || type === 'committed_transcript_with_timestamps') {
                        const text = String(ev.text || '').trim();
                        if (text) callbacks.onTranscript?.(text);
                        return;
                    }
                    if (type.includes('error') || ev.error) {
                        const message = ev.error?.message || ev.message || ev.error || type;
                        const err = new Error(`Scribe error: ${message}`);
                        if (!settled) finishReject(err);
                        else callbacks.onerror?.(err);
                    }
                    return;
                }

                const type = ev.type || '';
                if (type === 'session.updated' || (type === 'session.created' && !settled)) {
                    if (type === 'session.updated') finishReady();
                    return;
                }
                if (type === 'conversation.item.input_audio_transcription.completed') {
                    const text = String(ev.transcript || '').trim();
                    if (text) callbacks.onTranscript?.(text);
                    if (ev.item_id) {
                        try {
                            transport.sendJson({ type: 'conversation.item.delete', item_id: ev.item_id });
                        } catch {}
                    }
                    return;
                }
                if (type === 'response.done') {
                    for (const item of ev.response?.output || []) {
                        if (item?.id) {
                            try {
                                transport.sendJson({ type: 'conversation.item.delete', item_id: item.id });
                            } catch {}
                        }
                    }
                    return;
                }
                if (type === 'error') {
                    const message = ev.error?.message || ev.message || JSON.stringify(ev.error || ev);
                    const err = new Error(`OpenRouter Realtime error: ${message}`);
                    if (!settled) finishReject(err);
                    else callbacks.onerror?.(err);
                }
            } catch (error) {
                callbacks.onerror?.(error);
            }
        });

        socket.on('error', error => {
            if (!settled) finishReject(error);
            else callbacks.onerror?.(error);
        });

        socket.on('close', (code, reason) => {
            clearTimeout(timeout);
            transport.close();
            const text = reason?.toString() || '';
            if (ready) callbacks.onclose?.({ code, reason: text });
            if (!settled) {
                const err = /** @type {Error & {code?:number, statusCode?:number}} */ (
                    new Error(`OpenRouter Realtime closed during setup (${code}${text ? `: ${text}` : ''})`)
                );
                err.code = code;
                err.statusCode = httpStatus;
                settled = true;
                reject(err);
            }
        });
    });
}

/**
 * Connects to OpenRouter Realtime Audio with automatic retries for transient 503/429 alpha errors.
 * @param {{apiKey:string, modelId?:string, language?:string, vadPreset?:string, callbacks?:RealtimeCallbacks, timeoutMs?:number, maxConnectRetries?:number, retryDelayMs?:number, WebSocketImpl?:typeof WebSocket}} options
 */
async function connectOpenRouterRealtime({
    apiKey,
    modelId,
    language = 'en-US',
    vadPreset = 'fast',
    callbacks = {},
    timeoutMs = 15000,
    maxConnectRetries = 3,
    retryDelayMs = 1000,
    WebSocketImpl = WebSocket,
}) {
    const model = transcriptionModelById(modelId);
    let lastError = null;
    for (let attempt = 1; attempt <= maxConnectRetries; attempt++) {
        try {
            return await connectOnce({ apiKey, model, language, vadPreset, callbacks, timeoutMs, WebSocketImpl });
        } catch (error) {
            lastError = error;
            const status = /** @type {any} */ (error).statusCode || 0;
            const retryable = status === 503 || status === 502 || status === 504 || status === 429 || /503|429|temporarily unavailable/i.test(error.message);
            if (!retryable || attempt >= maxConnectRetries) throw error;
            await new Promise(resolve => setTimeout(resolve, retryDelayMs * attempt));
        }
    }
    throw lastError;
}

module.exports = {
    REALTIME_ENDPOINT,
    TRANSCRIPTION_MODELS,
    transcriptionModelById,
    languageCodeOf,
    vadSilenceMs,
    buildRealtimeConnectUrl,
    isFatalRealtimeClose,
    OpenRouterRealtimeTransport,
    connectOpenRouterRealtime,
};
