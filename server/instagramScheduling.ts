const MINIMUM_SCHEDULE_LEAD_MS = 5 * 60 * 1000;

export function validateInstagramScheduleTime(value: Date, now = new Date()) {
  if (Number.isNaN(value.getTime())) throw new Error("Choose a valid date and time for Instagram.");
  if (value.getTime() < now.getTime() + MINIMUM_SCHEDULE_LEAD_MS) {
    throw new Error("Choose a time at least 5 minutes from now so Instagram has time to receive it.");
  }
  return value;
}

/** Heartbeat uses a one-time-shaped UTC cron (the callback disables the task after handling it). */
export function instagramScheduleCron(value: Date) {
  if (Number.isNaN(value.getTime())) throw new Error("Choose a valid date and time for Instagram.");
  return `0 ${value.getUTCMinutes()} ${value.getUTCHours()} ${value.getUTCDate()} ${value.getUTCMonth() + 1} *`;
}

export function defaultInstagramScheduleInput(now = new Date()) {
  const value = new Date(now.getTime() + 60 * 60 * 1000);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}
