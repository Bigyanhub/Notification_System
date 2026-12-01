const COMMON_TIMEZONES = [
  'Asia/Kathmandu',
  'UTC',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
];

/**
 * Auto-detects the browser's current IANA timezone, falling back to 'Asia/Kathmandu'.
 */
export function detectBrowserTimezone() {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return detected || 'Asia/Kathmandu';
  } catch {
    return 'Asia/Kathmandu';
  }
}

/**
 * Builds deduplicated timezone list always preserving any custom/detected timezone.
 */
export function getTimezoneOptions(extraTimezone = null) {
  const detected = detectBrowserTimezone();
  const set = new Set([detected, ...(extraTimezone ? [extraTimezone] : []), ...COMMON_TIMEZONES]);
  return Array.from(set);
}
