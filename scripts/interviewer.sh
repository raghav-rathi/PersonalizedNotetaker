#!/bin/bash
# Speaks the interviewer's lines from docs/testing/devops-interview-test-script.md through the speakers,
# so the app hears them the way it hears a real call. Usage:
#   bash scripts/interviewer.sh I3      speak one line
#   bash scripts/interviewer.sh list    show every line
# Set VOICE or RATE to change the voice, for example VOICE=Daniel bash scripts/interviewer.sh I1
set -euo pipefail

VOICE="${VOICE:-Samantha}"
RATE="${RATE:-185}"

speak() { say -v "$VOICE" -r "$RATE" "$1"; }

line() {
    case "$1" in
        # Job Interview profile
        I1) speak "Hi, can you hear me okay?" ;;
        I2) speak "Great. To start, tell me a bit about yourself." ;;
        I3) speak "What's the difference between a Kubernetes Deployment and a StatefulSet?" ;;
        I4) speak "Why would a StatefulSet need a headless service?" ;;
        I5) speak "Okay, makes sense." ;;
        # One question with a pause in the middle: it must end up in one card.
        I6) speak "How would you design a CI CD pipeline"; sleep 2.5; speak "for twenty microservices running on EKS?" ;;
        I7) speak "When would you pick Terraform over writing Python scripts against the AWS API?" ;;
        I8) speak "Can you look at this manifest? Why is the pod crash looping?" ;;
        I9) speak "Why does line nineteen use the latest tag for the image?" ;;
        I10) speak "I'm sharing a design doc with you, can you open it?" ;;
        I11) speak "Okay, what do you think about section two?" ;;
        I12) speak "Design a zero downtime deployment strategy for a stateful payments service." ;;
        I13) speak "What's the rollback time with that approach?" ;;
        I14) speak "That's wrong, the readiness probe would fail during the migration. Can you fix it?" ;;
        # Coding Round profile
        C1) speak "Here's the problem, take a minute to read it." ;;
        C2) speak "Can you do better than sorting everything?" ;;
        C3) speak "Why a heap and not just sorting?" ;;
        C4) speak "What if the log file is fifty gigabytes and doesn't fit in memory?" ;;
        C5) speak "Walk me through your code on the example." ;;
        # LLD and HLD profiles
        L1) speak "Let's do a low level design. Design a rate limiter that our API gateway can use." ;;
        L2) speak "How would you keep it correct when two requests for the same user arrive at the same time?" ;;
        H1) speak "Design a centralized logging system for five hundred microservices." ;;
        H2) speak "How would you handle a burst of ten times the normal log volume?" ;;
        # Tech Meeting profile
        M1) speak "Bharat, what changed in the payments API release?" ;;
        M2) speak "Priya, can you share the deck?" ;;
        M3) speak "Can everyone see my screen?" ;;
        M4) speak "Bharat, why is there a spike of five oh three errors in these logs?" ;;
        M5) speak "Bharat, what's the rollback plan if the migration fails?" ;;
        M6) speak "Okay, moving on to the next item." ;;
        M7) speak "Bharat, when is the release window?" ;;
        *) echo "Unknown line: $1 (try: bash scripts/interviewer.sh list)" >&2; exit 1 ;;
    esac
}

if [ "${1:-list}" = "list" ]; then
    grep -E '^[[:space:]]+[A-Z][0-9]+\)' "$0" | sed -E 's/"; sleep 2.5; speak "/ … /; s/^[[:space:]]+([A-Z][0-9]+)\) speak "(.*)" ;;$/\1  \2/'
    exit 0
fi
for id in "$@"; do line "$id"; done
