import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/supabaseQuery';
import { db } from '@/lib/supabaseEntities';
import { useAuth } from '../components/shared/GuestContext';
import SystemErrorBanner from '../components/shared/SystemErrorBanner';
import useAccountRole from '@/hooks/useAccountRole';
import { C } from '@/lib/designTokens';
import { isVessel } from '../components/shared/DateStatusUtils';
import { ListSkeleton } from '../components/shared/Skeletons';
import SignUpPromptDialog from '../components/shared/SignUpPromptDialog';
import PostCard from '../components/community/PostCard';
import PostCreateDialog from '../components/community/PostCreateDialog';
import { Search, Ship, Car, MessageSquare, PenLine, Users, X, Loader2 } from 'lucide-react';

const marine = { primary: '#0C7B93', light: '#E0F7FA', border: '#B2EBF2', text: '#0A3D4D', muted: '#6B9EA8', grad: 'linear-gradient(135deg, #065A6E 0%, #0C7B93 100%)' };

export default function Community() {
  const { isGuest, isAuthenticated, user, guestVehicles } = useAuth();
  // Active-workspace scope so the "מהצי שלי" picker + vessel toggle
  // reflect the workspace the user is currently in. Pre-fix the page
  // always queried the first membership returned by the DB and could
  // show a personal car as the user's "fleet" while they were inside a
  // business workspace.
  const { accountId } = useAccountRole();
  const queryClient = useQueryClient();
  const [domain, setDomain] = useState('vehicle');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResultPostIds, setSearchResultPostIds] = useState(null); // null = no search active
  const [showCreate, setShowCreate] = useState(false);
  const [showSignUp, setShowSignUp] = useState(false);
  const [hasVessel, setHasVessel] = useState(false);
  const [userVehicles, setUserVehicles] = useState([]);
  const searchInputRef = useRef(null);
  // Post id to focus when arriving via the "Yossi commented on your
  // post" notification deep link (/Community?post=<id>). null = no
  // focus; the URL param is read once on mount and held until the
  // matching <PostCard> renders so we can scroll-into-view + briefly
  // ring it. Cleared after the highlight so refresh doesn't re-pulse.
  const [highlightPostId, setHighlightPostId] = useState(() => {
    try { return new URL(window.location.href).searchParams.get('post') || null; }
    catch { return null; }
  });

  const T = domain === 'vessel' ? marine : C;
  const canInteract = isAuthenticated && !isGuest;

  useEffect(() => {
    if (isGuest) {
      setHasVessel((guestVehicles || []).some(v => isVessel(v.vehicle_type, v.nickname)));
      return;
    }
    if (!isAuthenticated || !accountId) return;
    (async () => {
      try {
        const vehicles = await db.vehicles.filter({ account_id: accountId }, { light: true });
        setUserVehicles(vehicles);
        setHasVessel(vehicles.some(v => isVessel(v.vehicle_type, v.nickname)));
      } catch {}
    })();
  }, [isGuest, isAuthenticated, accountId]);

  // Debounce search input
  useEffect(() => {
    if (!search.trim()) { setDebouncedSearch(''); setSearchResultPostIds(null); return; }
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Server-side search: posts + comments
  useEffect(() => {
    if (!debouncedSearch) { setSearchResultPostIds(null); return; }
    let cancelled = false;
    (async () => {
      setSearching(true);
      try {
        // Escape PostgREST ilike wildcards — a user typing "10%" or "foo_bar"
        // should match the literal characters, not act as a SQL pattern. The
        // backslash also needs escaping (\\ in the replacement string).
        // Comma also has to be escaped because we build a comma-separated
        // .or() expression below; an unescaped comma would inject a second
        // filter clause. Double-quote wrapping shields the rest of the
        // special-char surface PostgREST recognizes.
        const escaped = debouncedSearch
          .replace(/\\/g, '\\\\')
          .replace(/%/g, '\\%')
          .replace(/_/g, '\\_');
        const q = `%${escaped}%`;
        // Search in posts body + author_name.
        // Queries community_posts_visible (not community_posts directly) so
        // search results never include posts authored by users the current
        // user has blocked. Required by Apple Guideline 1.2 — blocked content
        // must be hidden across all feed surfaces, including search.
        const [postsRes, commentsRes] = await Promise.all([
          supabase.from('community_posts_visible').select('id').eq('domain', domain)
            .or(`body.ilike."${q}",author_name.ilike."${q}"`).limit(100),
          supabase.from('community_comments').select('post_id').ilike('body', q).limit(100),
        ]);
        if (cancelled) return;
        const postIdSet = new Set();
        (postsRes.data || []).forEach(p => postIdSet.add(p.id));
        (commentsRes.data || []).forEach(c => postIdSet.add(c.post_id));
        setSearchResultPostIds(postIdSet);
      } catch { if (!cancelled) setSearchResultPostIds(new Set()); }
      finally { if (!cancelled) setSearching(false); }
    })();
    return () => { cancelled = true; };
  }, [debouncedSearch, domain]);

  const { data: posts = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['community_posts', domain],
    queryFn: async () => {
      try {
        // Reads from the community_posts_visible view (NOT the base table)
        // so blocked-user posts are filtered out by the server. Inserts /
        // updates / deletes still target community_posts directly — the
        // view is read-only by design. Required by Apple Guideline 1.2.
        const { data, error } = await supabase.from('community_posts_visible').select('*').eq('domain', domain)
          .order('created_at', { ascending: false }).limit(50);
        if (error) throw error;
        return data || [];
      } catch (err) { throw err; } // C2: surface failures as isError, not a silent empty feed
    },
    staleTime: 30 * 1000,
  });

  // Server-side admin block list (audit L-1). Replaces the per-admin
  // localStorage list with a global one — any admin can block; every
  // reader sees the block. Falls back gracefully when the table is
  // missing (returns empty array → no extra filter, identical to the
  // pre-migration behavior). Wrapped with withTimeout so a hung query
  // can't pin Community in a permanent loading state.
  const { data: serverBlockedIds = [] } = useQuery({
    queryKey: ['community_blocked_users'],
    queryFn: async () => {
      try {
        const { data, error } = await withTimeout(
          supabase.from('community_blocked_users').select('user_id'),
          'community_blocked_users',
        );
        if (error) return [];
        return (data || []).map(r => r.user_id).filter(Boolean);
      } catch {
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,    // 5 min — admin moderation is rare
    refetchOnWindowFocus: false,
  });

  const postIds = posts.map(p => p.id).filter(Boolean);
  const { data: commentCounts = {} } = useQuery({
    queryKey: ['community_comment_counts', domain, [...postIds].sort().join(',')],
    queryFn: async () => {
      if (postIds.length === 0) return {};
      try {
        const { data } = await supabase.from('community_comments').select('post_id').in('post_id', postIds);
        const counts = {};
        (data || []).forEach(c => { counts[c.post_id] = (counts[c.post_id] || 0) + 1; });
        return counts;
      } catch { return {}; }
    },
    enabled: postIds.length > 0,
    staleTime: 30 * 1000,
  });

  const { data: interactionsData = {} } = useQuery({
    queryKey: ['community_interactions', domain, user?.id, postIds.length],
    queryFn: async () => {
      if (!user || postIds.length === 0) return {};
      try {
        const [likesRes, reactionsRes, savedRes] = await Promise.all([
          supabase.from('community_likes').select('post_id, user_id').in('post_id', postIds),
          supabase.from('community_reactions').select('post_id, user_id, emoji').in('post_id', postIds),
          supabase.from('community_saved').select('post_id').eq('user_id', user.id).in('post_id', postIds),
        ]);
        const result = {};
        postIds.forEach(pid => { result[pid] = { likeCount: 0, liked: false, reactionCounts: {}, myReaction: null, saved: false }; });
        (likesRes.data || []).forEach(l => {
          if (result[l.post_id]) {
            result[l.post_id].likeCount++;
            if (l.user_id === user.id) result[l.post_id].liked = true;
          }
        });
        (reactionsRes.data || []).forEach(r => {
          if (result[r.post_id]) {
            result[r.post_id].reactionCounts[r.emoji] = (result[r.post_id].reactionCounts[r.emoji] || 0) + 1;
            if (r.user_id === user.id) result[r.post_id].myReaction = r.emoji;
          }
        });
        (savedRes.data || []).forEach(s => {
          if (result[s.post_id]) result[s.post_id].saved = true;
        });
        return result;
      } catch { return {}; }
    },
    enabled: !!user && postIds.length > 0,
    staleTime: 15 * 1000,
  });

  const domainVehicles = useMemo(() =>
    userVehicles.filter(v => domain === 'vessel' ? isVessel(v.vehicle_type, v.nickname) : !isVessel(v.vehicle_type, v.nickname)),
  [userVehicles, domain]);

  const filteredPosts = useMemo(() => {
    // Combine the server-side admin block list (audit L-1) with the
    // legacy localStorage list. The localStorage entries act as a
    // session-local fallback for the brief window between a block
    // action and the server cache invalidation, plus as defense-in-
    // depth when the server list is unreachable.
    let localBlocked = [];
    let reportedPosts = [];
    try { localBlocked = JSON.parse(localStorage.getItem('blocked_users') || '[]'); } catch {}
    try { reportedPosts = JSON.parse(localStorage.getItem('reported_posts') || '[]'); } catch {}
    const blockedSet  = new Set([...serverBlockedIds, ...localBlocked]);
    const reportedSet = new Set(reportedPosts);
    let result = posts.filter(p => !blockedSet.has(p.user_id) && !reportedSet.has(p.id));
    // Apply server-side search filter
    if (searchResultPostIds !== null) {
      result = result.filter(p => searchResultPostIds.has(p.id));
    }
    return result;
  }, [posts, searchResultPostIds, serverBlockedIds]);

  const vehicleMap = useMemo(() => {
    const map = {};
    userVehicles.forEach(v => { map[v.id] = v; });
    return map;
  }, [userVehicles]);

  const handleFab = () => {
    if (!canInteract) { setShowSignUp(true); return; }
    setShowCreate(true);
  };

  const tabs = [
    { key: 'vehicle', label: 'רכבים', icon: Car, color: C.primary },
    ...(hasVessel ? [{ key: 'vessel', label: 'כלי שייט', icon: Ship, color: marine.primary }] : []),
  ];

  return (
    <div dir="rtl" className="-mx-4 -mt-4" style={{ background: C.gray100, minHeight: '100dvh' }}>

      {/*  Hero Header  */}
      <div className="sticky top-0 z-30 relative" style={{ background: T.grad || C.grad }}>
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-16 -left-16 w-48 h-48 rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }} />
          <div className="absolute -bottom-8 -right-8 w-32 h-32 rounded-full" style={{ background: 'rgba(255,255,255,0.04)' }} />
        </div>
        <div className="relative z-10 px-4 pt-4 pb-3">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(255,255,255,0.2)' }}>
                <Users className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">קהילה וייעוץ</h1>
                <p className="text-[10px] font-medium" style={{ color: 'rgba(255,255,255,0.6)' }}>
                  {posts.length > 0 ? `${posts.length} שאלות` : 'שאלו את הקהילה'}
                </p>
              </div>
            </div>
          </div>

          {/* Search bar. always visible */}
          <div className="relative mb-2.5">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'rgba(255,255,255,0.5)' }} />
            {searching && <Loader2 className="absolute left-10 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin" style={{ color: 'rgba(255,255,255,0.5)' }} />}
            <input ref={searchInputRef} value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="חפש בפוסטים ובתגובות..."
              dir="rtl"
              className="w-full h-10 pr-10 pl-10 rounded-xl text-sm font-medium outline-none placeholder:text-white/40"
              style={{ background: 'rgba(255,255,255,0.15)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }} />
            {search && (
              <button onClick={() => { setSearch(''); searchInputRef.current?.focus(); }}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.25)' }}>
                <X className="w-3 h-3 text-white" />
              </button>
            )}
          </div>

          {/* Quick post bar */}
          <button onClick={handleFab}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-2xl transition-all active:scale-[0.99]"
            style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.2)' }}>
            <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              style={{ background: 'rgba(255,255,255,0.25)' }}>
              <PenLine className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-sm font-medium" style={{ color: 'rgba(255,255,255,0.7)' }}>מה השאלה שלך?</span>
          </button>
        </div>

        {/* Tabs */}
        {tabs.length > 1 && (
        <div className="flex px-4 gap-2 pb-3">
          {tabs.map(tab => {
            const active = domain === tab.key;
            return (
              <button key={tab.key} onClick={() => { setDomain(tab.key); setSearch(''); }}
                className="flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-bold transition-all active:scale-[0.95]"
                style={{
                  background: active ? '#fff' : 'rgba(255,255,255,0.2)',
                  color: active ? tab.color : '#fff',
                  boxShadow: active ? '0 2px 10px rgba(0,0,0,0.12)' : 'none',
                  border: active ? 'none' : '1px solid rgba(255,255,255,0.25)',
                }}>
                <tab.icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
        )}
      </div>

      {/*  Search result count  */}
      {debouncedSearch && !searching && (
        <div className="px-4 py-2 flex items-center justify-between" style={{ background: '#fff', borderBottom: `1px solid ${C.gray200}` }}>
          <p className="text-xs font-bold" style={{ color: filteredPosts.length > 0 ? T.primary : C.gray400 }}>
            {filteredPosts.length > 0
              ? `נמצאו ${filteredPosts.length} תוצאות עבור "${debouncedSearch}"`
              : `לא נמצאו תוצאות עבור "${debouncedSearch}"`
            }
          </p>
          <button onClick={() => setSearch('')} className="text-[10px] font-bold underline" style={{ color: C.gray400 }}>
            נקה חיפוש
          </button>
        </div>
      )}

      {/*  Feed  */}
      <div className="px-3 pt-3 pb-28">
        {isLoading ? <ListSkeleton count={4} variant="post" /> : isError ? (
          <SystemErrorBanner message="טעינת הקהילה נכשלה. בדוק את החיבור ונסה שוב." onRetry={() => refetch()} />
        ) : filteredPosts.length === 0 ? (
          debouncedSearch ? (
            /* No search results. suggest posting */
            <div className="text-center py-16 px-6 card-animate">
              <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
                style={{ background: T.light || C.gray100 }}>
                <Search className="w-8 h-8" style={{ color: T.primary, opacity: 0.3 }} />
              </div>
              <h3 className="text-base font-bold mb-2" style={{ color: C.gray800 }}>לא מצאנו תוצאות</h3>
              <p className="text-sm mb-5 leading-relaxed max-w-[250px] mx-auto" style={{ color: C.gray400 }}>
                נראה שעוד לא שאלו על זה. אולי תהיה הראשון?
              </p>
              <button onClick={handleFab}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl text-sm font-bold text-white transition-all active:scale-[0.97]"
                style={{ background: T.grad || T.primary, boxShadow: `0 6px 24px ${T.primary}40` }}>
                <PenLine className="w-4 h-4" /> שאל את הקהילה
              </button>
            </div>
          ) : (
            /* Empty feed. no posts at all */
            <div className="text-center py-20 px-6 card-animate">
              <div className="relative w-24 h-24 mx-auto mb-5">
                <div className="absolute inset-0 rounded-full" style={{ background: T.light || C.gray100 }} />
                <div className="absolute inset-0 rounded-full flex items-center justify-center">
                  <MessageSquare className="w-11 h-11" style={{ color: T.primary, opacity: 0.25 }} />
                </div>
                <div className="absolute -top-1 -right-1 w-8 h-8 rounded-full flex items-center justify-center"
                  style={{ background: C.yellow, boxShadow: '0 2px 8px rgba(255,191,0,0.4)' }}>
                  <PenLine className="w-4 h-4" style={{ color: C.text }} />
                </div>
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ color: C.gray800 }}>הקהילה מחכה לך</h3>
              <p className="text-sm mb-6 leading-relaxed max-w-[250px] mx-auto" style={{ color: C.gray400 }}>
                שאל כל שאלה על הרכב או הסירה. הקהילה, ברוך ויוסי עונים.
              </p>
              <button onClick={handleFab}
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl text-sm font-bold text-white transition-all active:scale-[0.97]"
                style={{ background: T.grad || T.primary, boxShadow: `0 6px 24px ${T.primary}40` }}>
                <PenLine className="w-4 h-4" /> פרסם שאלה ראשונה
              </button>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {filteredPosts.map((post, i) => {
              const isHighlighted = post.id === highlightPostId;
              return (
              <div key={post.id}
                id={`post-${post.id}`}
                ref={isHighlighted ? (el) => {
                  // Scroll the targeted post into view + brief
                  // ring-flash so the user sees exactly where the
                  // comment landed. Setting the state to null after
                  // the ring fades stops it from re-triggering on
                  // unrelated re-renders.
                  if (!el) return;
                  setTimeout(() => {
                    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
                  }, 80);
                  setTimeout(() => setHighlightPostId(null), 2200);
                } : undefined}
                className="card-animate"
                style={{
                  animationDelay: `${Math.min(i * 60, 300)}ms`,
                  outline: isHighlighted ? '3px solid #7C3AED' : 'none',
                  outlineOffset: isHighlighted ? '4px' : 0,
                  borderRadius: 16,
                  transition: 'outline-color 0.4s ease',
                }}>
              <PostCard post={post} T={T} canComment={canInteract}
                commentCount={commentCounts[post.id] || 0}
                vehicle={post.linked_vehicle_id ? vehicleMap[post.linked_vehicle_id] : null}
                interactions={interactionsData[post.id] || {}}
                onCommentAdded={() => queryClient.invalidateQueries({ queryKey: ['community_comment_counts', domain] })}
                searchQuery={debouncedSearch}
              />
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/*  Floating Action Button  */}
      <button onClick={handleFab}
        className="fixed z-40 flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-sm text-white transition-all active:scale-[0.95]"
        style={{ background: T.grad || T.primary, bottom: '72px', left: '50%', transform: 'translateX(-50%)', boxShadow: `0 4px 20px ${T.primary}50` }}>
        <PenLine className="w-4 h-4" /> פוסט חדש
      </button>

      <PostCreateDialog open={showCreate} onClose={() => setShowCreate(false)} domain={domain} vehicles={domainVehicles} T={T} />
      <SignUpPromptDialog open={showSignUp} onClose={() => setShowSignUp(false)} reason="כדי לפרסם בקהילה, יש להירשם" />
    </div>
  );
}
