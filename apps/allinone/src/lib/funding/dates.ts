const day = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
});

export function businessDate(value = new Date().toISOString()) {
  return !value || value.length === 10 ? value : day.format(Date.parse(value));
}

export function businessDateTime(value: string) {
  if (value.length === 10) return value;
  return `${businessDate(value)} ${clock.format(Date.parse(value))}`;
}

// Date-only events occur at Shanghai midnight. Only a date-only upper bound
// expands to the end of its day. Zoned timestamps always denote exact instants.
export function fundingTime(value: string, end = false) {
  if (value.length !== 10) return Date.parse(value);
  const standard = Date.parse(`${value}T00:00:00+08:00`) + (end ? 86400000 : 0);
  // Shanghai has used UTC+8 continuously since the last DST season in 1991.
  // For older dates find the local day boundary, including 23/25-hour days.
  if (value >= "1992-01-01") return standard - Number(end);
  let low = standard - 3600000, high = standard + 3600000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const local = day.format(mid);
    if (end ? local > value : local >= value) high = mid;
    else low = mid + 1;
  }
  return low - Number(end);
}

export function dateRange(start: string | null, end: string | null) {
  return {
    start: start ? fundingTime(start) : -Infinity,
    end: end ? fundingTime(end, true) : Infinity,
  };
}
