"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Check, LoaderCircle } from "lucide-react";

import { isOpenAddress } from "@/components/from-link";
import { errorText } from "@/components/settings/form-fields";
import { erpFetch } from "@/lib/erp-client";
import { useErpData } from "@/lib/use-erp-data";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  /** The page with the record it is about. */
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

const REFRESH_MS = 60_000;

function formatRelativeTime(dateString: string): string {
  const seconds = Math.floor(
    (new Date(dateString).getTime() - Date.now()) / 1000,
  );
  if (Number.isNaN(seconds)) return "";

  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const size = Math.abs(seconds);
  if (size < 60) return formatter.format(seconds, "second");
  if (size < 3600) return formatter.format(Math.round(seconds / 60), "minute");
  if (size < 86400) return formatter.format(Math.round(seconds / 3600), "hour");
  return formatter.format(Math.round(seconds / 86400), "day");
}

/** The latest notifications of the user. Looks for new ones every minute. */
export function NotificationBell() {
  const { data, error, reload } = useErpData<{
    notifications: NotificationItem[];
    unreadCount: number;
  }>("notifications");
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  const notifications = data?.notifications ?? [];
  const unread = data?.unreadCount ?? 0;

  useEffect(() => {
    function refresh() {
      if (document.visibilityState === "visible") reload();
    }
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  useEffect(() => {
    function onMouseDown(event: MouseEvent) {
      if (!container.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  /** `which` is an id, or nothing for all of them. */
  async function markAsRead(which?: string) {
    setBusy(true);
    setUpdateError(null);
    try {
      await erpFetch(`notifications/${which ? `${which}/read` : "read-all"}`, {
        method: "PATCH",
      });
      reload();
    } catch (err) {
      setUpdateError(errorText(err, "Unable to update notifications"));
    } finally {
      setBusy(false);
    }
  }

  async function follow({ id, link, isRead }: NotificationItem) {
    const mustReload = link !== null && isOpenAddress(link);
    setIsOpen(false);
    if (!isRead) await markAsRead(id);
    if (mustReload) window.location.reload();
  }

  return (
    <div className="topbar-popover-anchor" ref={container}>
      <button
        type="button"
        className="icon-button notification-button"
        aria-label={`${unread} unread notifications`}
        aria-expanded={isOpen}
        title={`${unread} unread notifications`}
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) reload();
        }}
      >
        <Bell size={19} />
        {unread > 0 && <span className="notification-dot" />}
      </button>

      {isOpen && (
        <div className="topbar-popover notification-popover">
          <div className="popover-heading">
            <div>
              <strong>Notifications</strong>
              <span>{unread} unread</span>
            </div>
            {unread > 0 && (
              <button
                type="button"
                className="button ml-auto mr-2"
                disabled={busy}
                onClick={() => void markAsRead()}
              >
                Mark all as read
              </button>
            )}
            <button
              type="button"
              className="popover-close"
              onClick={() => setIsOpen(false)}
              aria-label="Close notifications"
            >
              ×
            </button>
          </div>

          {(updateError ?? error) && (
            <div className="popover-error" role="alert">
              {updateError ?? error}
              <button
                type="button"
                onClick={() => {
                  setUpdateError(null);
                  reload();
                }}
              >
                Retry
              </button>
            </div>
          )}

          {!data && !error && (
            <div className="popover-empty">
              <LoaderCircle className="animate-spin" size={22} />
              <span>Loading notifications...</span>
            </div>
          )}

          {data && notifications.length === 0 && (
            <div className="popover-empty">
              <Bell size={23} />
              <strong>You&apos;re all caught up</strong>
              <span>No notifications available.</span>
            </div>
          )}

          {notifications.length > 0 && (
            <div className="notification-list">
              {notifications.map((notification) => {
                const { id, title, message, link, isRead, createdAt } =
                  notification;
                const content = (
                  <>
                    <div className="notification-title">{title}</div>
                    <p>{message}</p>
                    <span className="notification-time">
                      {formatRelativeTime(createdAt)}
                    </span>
                  </>
                );
                return (
                  <div
                    key={id}
                    className={`notification-item ${isRead ? "" : "notification-unread"}`}
                  >
                    {link ? (
                      <Link
                        href={link}
                        className="notification-content"
                        onClick={() => void follow(notification)}
                      >
                        {content}
                      </Link>
                    ) : (
                      <div className="notification-content">{content}</div>
                    )}
                    {!isRead && (
                      <button
                        type="button"
                        className="notification-read-button"
                        title="Mark as read"
                        aria-label={`Mark ${title} as read`}
                        disabled={busy}
                        onClick={() => void markAsRead(id)}
                      >
                        <Check size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
