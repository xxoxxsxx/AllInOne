import { randomUUID } from "node:crypto";

/** Give every submitted action its own receipt so repeated messages can be presented again. */
export function actionNoticeHref(path: string, params: Record<string, string>, hash?: string): string {
  const query = new URLSearchParams(params);
  query.set("notice", randomUUID());
  return `${path}?${query}${hash ? `#${hash}` : ""}`;
}
