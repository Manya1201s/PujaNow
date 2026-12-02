/**
 * One shared, live copy of the signed-in user's notifications for the navbar bell, the dashboards and the
 * notification panels, so marking something read in one place updates every unread count at once.
 *
 * Reads go through RLS (pn_notifications_select: own rows; the query also filters on user_id so an
 * admin's inbox shows only their own notifications). Notifications are created by the database
 * (booking, assignment, Samagri order and pandit-review triggers, or an admin), never by this module.
 *
 * Live updates use Supabase Realtime on public.notifications (added to the supabase_realtime
 * publication by 20261202140000_notifications.sql; Realtime applies the same RLS). Without it the
 * subscription is a harmless no-op and the list still refreshes when the tab regains focus.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from '@/lib/data';
import { refreshOnFocus } from '@/lib/bookingRequests';
import type { Notification } from '@/types';

interface State { userId: string | null; items: Notification[]; loading: boolean; error: string }

let state: State = { userId: null, items: [], loading: false, error: '' };
const listeners = new Set<() => void>();
let users = 0;
let stopLive: (() => void) | null = null;

const emit = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
const sortNewest = (items: Notification[]) => [...items].sort((a, b) => b.created_at.localeCompare(a.created_at));

async function load(userId: string) {
  try {
    const items = await fetchNotifications(userId);
    if (state.userId === userId) emit({ items, loading: false, error: '' });
  } catch (e: unknown) {
    if (state.userId === userId) emit({ loading: false, error: e instanceof Error ? e.message : 'Could not load notifications' });
  }
}

function start(userId: string) {
  stopLive?.();
  emit({ userId, items: [], loading: true, error: '' });
  void load(userId);
  const channel = supabase
    .channel(`notifications:${userId}:${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (payload) => {
      if (state.userId !== userId) return;
      if (payload.eventType === 'DELETE') {
        const id = (payload.old as { id?: string }).id;
        if (id) emit({ items: state.items.filter((n) => n.id !== id) });
        return;
      }
      const row = payload.new as Notification;
      if (!row?.id) return;
      const exists = state.items.some((n) => n.id === row.id);
      emit({ items: exists ? state.items.map((n) => (n.id === row.id ? row : n)) : sortNewest([row, ...state.items]) });
    })
    .subscribe();
  const stopFocus = refreshOnFocus(() => { if (state.userId === userId) void load(userId); });
  stopLive = () => { void supabase.removeChannel(channel); stopFocus(); };
}

function retain(userId: string | null) {
  users += 1;
  if (userId && state.userId !== userId) start(userId);
  if (!userId && state.userId) { stopLive?.(); stopLive = null; emit({ userId: null, items: [], loading: false, error: '' }); }
}

function release() {
  users -= 1;
  if (users <= 0) {
    users = 0;
    stopLive?.();
    stopLive = null;
    state = { userId: null, items: [], loading: false, error: '' };
  }
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;

/** The signed-in user's notifications, unread count and actions (shared by every component that uses it). */
export function useNotifications(userId: string | null | undefined) {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  const uid = userId || null;

  useEffect(() => {
    retain(uid);
    return release;
  }, [uid]);

  const items = s.userId === uid ? s.items : [];
  const unread = items.filter((n) => !n.is_read).length;

  const markRead = useCallback(async (n: Notification) => {
    if (n.is_read) return;
    emit({ items: state.items.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)) });
    try { await markNotificationRead(n.id); } catch { if (uid) void load(uid); }
  }, [uid]);

  const markAllRead = useCallback(async () => {
    if (!uid) return;
    const before = state.items;
    emit({ items: state.items.map((x) => ({ ...x, is_read: true })) });
    try { await markAllNotificationsRead(uid); } catch (e) { emit({ items: before }); throw e; }
  }, [uid]);

  const refresh = useCallback(() => { if (uid) void load(uid); }, [uid]);

  return { items, unread, loading: s.userId === uid ? s.loading : Boolean(uid), error: s.userId === uid ? s.error : '', markRead, markAllRead, refresh };
}
