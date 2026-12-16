const TECH_INTERVIEW_PROFILES = new Set(['interview', 'coding', 'lld', 'hld']);

/** @param {string|null|undefined} profile */
function isTechInterviewProfile(profile) {
    return TECH_INTERVIEW_PROFILES.has(String(profile || ''));
}

/**
 * @param {string|null|undefined} profile
 * @param {{codingMode?:boolean}} [options]
 */
function usesTwoPartScreen(profile, { codingMode = false } = {}) {
    return Boolean(codingMode) || isTechInterviewProfile(profile);
}

module.exports = { TECH_INTERVIEW_PROFILES, isTechInterviewProfile, usesTwoPartScreen };
