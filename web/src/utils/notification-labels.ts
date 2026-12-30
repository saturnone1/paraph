import type { NotificationKind } from "../api/client";
import { t } from "../i18n";

export function notificationLabel(kind: NotificationKind): string {
  return t(`notifications.kind.${kind}`);
}
