import type { Ingredient, Leftover } from "../types";

const DEFAULT_NOTIFICATION_COOLDOWN_MS = 1000 * 60 * 60 * 6;
const MAX_INDIVIDUAL_NOTIFICATIONS = 3;
const notificationCooldownCache = new Map<string, number>();

export type NotificationType = "expired" | "critical" | "warning";

export interface ExpiringItem {
  daysLeft: number;
  expiration_date: string;
  id: string;
  name: string;
  type: "ingredient" | "leftover";
}

export interface Notification {
  description: string;
  /** Absent when the notification summarizes several items. */
  item?: ExpiringItem;
  message: string;
  /** For a summary, the most severe type it covers. */
  notificationType: NotificationType;
}

interface ItemNotification extends Notification {
  item: ExpiringItem;
}

const SEVERITY_ORDER: NotificationType[] = ["expired", "critical", "warning"];

export interface NotificationServiceOptions {
  criticalDays?: number;
  ingredients: Ingredient[];
  leftovers: Leftover[];
  notificationCooldownMs?: number;
  notificationEnabled?: boolean;
  onNotify: (notification: Notification) => void;
  warningDays?: number;
}

function getNotificationCacheKey(notification: ItemNotification): string {
  return [
    notification.item.type,
    notification.item.id,
    notification.notificationType,
    notification.item.expiration_date,
  ].join(":");
}

function shouldEmitNotification(
  notification: ItemNotification,
  notificationCooldownMs: number
): boolean {
  if (notificationCooldownMs <= 0) {
    return true;
  }

  const key = getNotificationCacheKey(notification);
  const now = Date.now();
  const lastNotificationTime = notificationCooldownCache.get(key);

  if (
    typeof lastNotificationTime === "number" &&
    now - lastNotificationTime < notificationCooldownMs
  ) {
    return false;
  }

  notificationCooldownCache.set(key, now);
  return true;
}

export function clearNotificationCooldownCache() {
  notificationCooldownCache.clear();
}

function getItemsLabel(notifications: ItemNotification[]): string {
  const types = new Set(notifications.map(({ item }) => item.type));
  if (types.size > 1) {
    return "items";
  }
  return types.has("ingredient") ? "ingredients" : "leftovers";
}

function summarizeNotifications(
  notifications: ItemNotification[]
): Notification {
  const counts: Record<NotificationType, number> = {
    expired: 0,
    critical: 0,
    warning: 0,
  };
  for (const { notificationType } of notifications) {
    counts[notificationType] += 1;
  }
  const severities = SEVERITY_ORDER.filter((severity) => counts[severity] > 0);

  return {
    message: `${notifications.length} ${getItemsLabel(notifications)} expired or expiring soon.`,
    description: severities
      .map((severity) => `${counts[severity]} ${severity}`)
      .join(", "),
    notificationType: severities[0],
  };
}

/**
 * Notifies about each due item, or once with a summary when more than
 * MAX_INDIVIDUAL_NOTIFICATIONS are due. Adding a toast re-renders the ones
 * already open, so the cost of one per item grows quadratically.
 */
export function checkExpiringItems({
  ingredients,
  leftovers,
  criticalDays,
  warningDays,
  notificationEnabled = true,
  notificationCooldownMs = DEFAULT_NOTIFICATION_COOLDOWN_MS,
  onNotify,
}: NotificationServiceOptions) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const crit = typeof criticalDays === "number" ? criticalDays : 3;
  const warn = typeof warningDays === "number" ? warningDays : 7;

  const due: ItemNotification[] = [];

  // Helper to process a list
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: TODO refactor; tracked separately
  function processItems(
    items: (Ingredient | Leftover)[],
    type: "ingredient" | "leftover"
  ) {
    for (const item of items) {
      const expirationDate = item.expiration_date;
      if (!expirationDate) {
        continue;
      }

      const expDate = new Date(expirationDate);
      expDate.setHours(0, 0, 0, 0);
      const diffTime = expDate.getTime() - today.getTime();
      const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      let notificationType: NotificationType | null = null;
      let message = "";
      if (daysLeft < 0) {
        notificationType = "expired";
        message = `${item.name} expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} ago.`;
      } else if (daysLeft <= crit) {
        notificationType = "critical";
        message = `${item.name} expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"} (critical).`;
      } else if (daysLeft <= warn) {
        notificationType = "warning";
        message = `${item.name} expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"} (warning).`;
      }
      if (notificationType && notificationEnabled) {
        const notification: ItemNotification = {
          item: {
            id: item.id,
            name: item.name,
            expiration_date: expirationDate,
            type,
            daysLeft,
          },
          notificationType,
          message,
          description: `${type === "ingredient" ? "Ingredient" : "Leftover"}: ${item.name}`,
        };

        if (shouldEmitNotification(notification, notificationCooldownMs)) {
          due.push(notification);
        }
      }
    }
  }

  processItems(ingredients, "ingredient");
  processItems(leftovers, "leftover");

  if (due.length > MAX_INDIVIDUAL_NOTIFICATIONS) {
    onNotify(summarizeNotifications(due));
    return;
  }
  for (const notification of due) {
    onNotify(notification);
  }
}
