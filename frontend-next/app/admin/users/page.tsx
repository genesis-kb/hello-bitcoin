"use client";

import { useEffect, useState } from "react";
import { AppShell, useCurrentUser } from "@/components/AppShell";
import { BackLink, EmptyMessage, Loading, LoadError, TD, TH } from "@/components/ui";
import { apiDate } from "@/components/Verdict";
import { apiSend, errorDetail, getJson, TimedOut, type User } from "@/lib/api";

const fmtJoined = (iso: string) =>
  apiDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function RolePill({ role }: { role: string }) {
  const base = "inline-flex min-h-[26px] items-center rounded-full px-2.5 text-[13px] font-bold";
  return role === "admin" ? (
    <span className={`${base} bg-ink text-btc`}>admin</span>
  ) : (
    <span className={`${base} border-[1.5px] border-num text-grey`}>{role}</span>
  );
}

function UserManagement() {
  const [users, setUsers] = useState<User[] | "error" | null>(null);
  const meId = useCurrentUser().user?.id ?? null;
  // One message per user, so with several changes at once a later success can't hide an earlier failure.
  const [notices, setNotices] = useState<Record<number, { ok: boolean; text: string }>>({});
  const setNotice = (id: number, notice: { ok: boolean; text: string } | null) =>
    setNotices((all) => {
      const next = { ...all };
      if (notice) next[id] = notice;
      else delete next[id];
      return next;
    });
  // Users whose role change is in flight; several can be at once.
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const markBusy = (id: number, on: boolean) =>
    setBusy((ids) => {
      const next = new Set(ids);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  useEffect(() => {
    let live = true;
    getJson<User[]>("/admin/users").then(
      (list) => live && setUsers(list),
      () => live && setUsers("error"),
    );
    return () => {
      live = false;
    };
  }, []);

  async function toggleRole(u: User) {
    const role = u.role === "admin" ? "user" : "admin";
    // Admin rights are a big change either way, so ask first, as deleting a problem does.
    const question =
      role === "admin"
        ? `Make ${u.username} an admin? They will be able to edit and delete problems and change other users' roles.`
        : `Remove admin rights from ${u.username}?`;
    if (!confirm(question)) return;
    markBusy(u.id, true);
    setNotice(u.id, null);
    try {
      const res = await apiSend("PUT", `/admin/users/${u.id}/role`, { role });
      if (res.ok) {
        const updated = (await res.json()) as User;
        setUsers((list) => (Array.isArray(list) ? list.map((x) => (x.id === updated.id ? updated : x)) : list));
        setNotice(u.id, { ok: true, text: `${updated.username}'s role updated to ${updated.role}.` });
      } else {
        setNotice(u.id, { ok: false, text: await errorDetail(res, "Update failed.") });
      }
    } catch (e) {
      setNotice(u.id, {
        ok: false,
        text:
          e instanceof TimedOut
            ? `The server took too long to answer, so ${u.username}'s role may or may not have changed. Reload the page to check.`
            : `Couldn't update ${u.username}'s role: no connection to the server.`,
      });
    } finally {
      markBusy(u.id, false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/admin/">Dashboard</BackLink>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h1 className="m-0 text-[clamp(32px,3.4vw,46px)] font-extrabold leading-none tracking-[-0.03em]">User management</h1>
        {Array.isArray(users) && <span className="text-[15px] text-grey">{users.length} users</span>}
      </div>
      <div role="status" className="flex min-h-6 flex-col gap-1">
        {Object.entries(notices).map(([id, n]) => (
          <p key={id} className={`m-0 font-semibold ${n.ok ? "text-pass" : "text-fail"}`}>
            {n.text}
          </p>
        ))}
      </div>

      {users === null ? (
        <Loading />
      ) : users === "error" ? (
        <LoadError>Failed to load users.</LoadError>
      ) : users.length === 0 ? (
        <EmptyMessage>No users found.</EmptyMessage>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[15px]">
            <thead>
              <tr>
                <th scope="col" className={TH}>ID</th>
                <th scope="col" className={TH}>Username</th>
                <th scope="col" className={TH}>Email</th>
                <th scope="col" className={TH}>Role</th>
                <th scope="col" className={TH}>Joined</th>
                <th scope="col" className={TH}>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-line">
                  <td className={TD}>{u.id}</td>
                  <td className={TD}>
                    <strong>{u.username}</strong>
                    {u.id === meId && <span className="text-grey"> (you)</span>}
                  </td>
                  <td className={TD}>{u.email}</td>
                  <td className={TD}>
                    <RolePill role={u.role} />
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>{fmtJoined(u.created_at)}</td>
                  <td className={TD}>
                    {/* The API won't let admins change their own role, so there's no button for it. */}
                    {u.id !== meId && (
                      <button
                        type="button"
                        onClick={() => toggleRole(u)}
                        disabled={busy.has(u.id)}
                        className="min-h-9 rounded-[9px] border-2 border-ink bg-white px-3 text-[14px] font-bold disabled:opacity-50"
                      >
                        {u.role === "admin" ? "Revoke admin" : "Make admin"}
                        <span className="sr-only"> for {u.username}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AppShell active="admin" requireAdmin>
      <UserManagement />
    </AppShell>
  );
}
