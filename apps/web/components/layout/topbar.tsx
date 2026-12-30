
"use client";

// import { useEffect, useRef, useState } from "react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Menu,
  Sun,
  Moon,
  ChevronDown,
  Settings,
  ShieldCheck,
  LogOut,
  LoaderCircle,
} from "lucide-react";

import type { DashboardUser } from "./app-shell";
import { GlobalSearch } from "./global-search";
import { NotificationBell } from "./notification-bell";
import { areaName } from "./sidebar";

interface TopbarProps {
  onMenuClick: () => void;
  currentUser?: DashboardUser;
}

function subscribeToHydration() {
  return () => {};
}

function getClientSnapshot() {
  return true;
}

function getServerSnapshot() {
  return false;
}

export function Topbar({
  onMenuClick,
  currentUser,
}: TopbarProps) {
  const router = useRouter();
  const pathname = usePathname();

  const { resolvedTheme, setTheme } = useTheme();

  // Prevent theme-dependent markup from causing hydration mismatches.
  const mounted = useSyncExternalStore(
  subscribeToHydration,
  getClientSnapshot,
  getServerSnapshot,
);

  const [profileOpen, setProfileOpen] = useState(false);

  const [loggingOut, setLoggingOut] = useState(false);

  const [logoutError, setLogoutError] = useState("");

  const profileRef = useRef<HTMLDivElement>(null);

  const fullName = currentUser
    ? `${currentUser.firstName} ${currentUser.lastName}`
    : "Loading profile";

  const initials = currentUser
    ? `${currentUser.firstName.charAt(0)}${currentUser.lastName.charAt(0)}`.toUpperCase()
    : "—";

  // Close the profile menu when clicking outside it.
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
        setProfileOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, []);

  // Log out through the Next.js API route.
  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError("");

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to log out",
        );
      }

      router.replace("/login");
      router.refresh();
    } catch (error) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Unable to log out",
      );

      setLoggingOut(false);
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-button mobile-menu-button"
          aria-label="Open navigation"
          onClick={onMenuClick}
        >
          <Menu size={21} />
        </button>

        <div className="breadcrumb">
          <span className="breadcrumb-muted">Workspace</span>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-current">
            {areaName(pathname) ?? "Dashboard"}
          </span>
        </div>
      </div>

      <div className="topbar-right">
        <GlobalSearch />

        <div className="topbar-divider" />

        {/* Theme toggle */}
        <button
          type="button"
          className="icon-button theme-toggle"
          aria-label={
            !mounted
              ? "Change theme"
              : resolvedTheme === "dark"
                ? "Switch to light theme"
                : "Switch to dark theme"
          }
          onClick={() =>
            setTheme(resolvedTheme === "dark" ? "light" : "dark")
          }
        >
          {!mounted ? (
            <Sun size={19} />
          ) : resolvedTheme === "dark" ? (
            <Sun size={19} />
          ) : (
            <Moon size={19} />
          )}
        </button>

        <NotificationBell />

        <div className="topbar-divider profile-divider" />

        {/* Profile dropdown */}
        <div className="topbar-popover-anchor" ref={profileRef}>
          <button
            type="button"
            className="profile-menu"
            title={currentUser?.email ?? "Loading profile"}
            aria-expanded={profileOpen}
            onClick={() => {
                    setProfileOpen((previous) => !previous);
            }}
          >
            <div className="avatar">{initials}</div>

            <div className="profile-copy">
              <span className="profile-name">{fullName}</span>

              <span className="profile-role">
                {currentUser?.email ?? "Loading..."}
              </span>
            </div>

            <ChevronDown size={15} className="muted-icon" />
          </button>

          {profileOpen && (
            <div className="topbar-popover profile-popover">
              <div className="popover-user">
                <div className="avatar">{initials}</div>

                <div>
                  <strong>{fullName}</strong>
                  <span>{currentUser?.email}</span>
                </div>
              </div>

              <div className="popover-divider" />

              <button
                type="button"
                className="popover-action"
                onClick={() => {
                  setProfileOpen(false);
                  router.push("/settings");
                }}
              >
                <Settings size={16} />
                Account settings
              </button>

              <button
                type="button"
                className="popover-action"
                onClick={() => {
                  setProfileOpen(false);
                  router.push("/account/security");
                }}
              >
                <ShieldCheck size={16} />
                Account security
              </button>

              {logoutError && (
                <div className="popover-error">
                  {logoutError}
                </div>
              )}

              <button
                type="button"
                className="popover-action popover-logout"
                disabled={loggingOut}
                onClick={handleLogout}
              >
                {loggingOut ? (
                  <LoaderCircle
                    size={16}
                    className="animate-spin"
                  />
                ) : (
                  <LogOut size={16} />
                )}

                {loggingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
