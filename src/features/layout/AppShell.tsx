import { Avatar, Button, Card, Chip, Input } from "@heroui/react";
import {
  Bell,
  Download,
  Home,
  Library,
  ListMusic,
  ListPlus,
  Play,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { identity } from "../../domain/mock-data";
import { MiniPlayer } from "../playback/components/MiniPlayer";
import { PlayerSheet } from "../playback/components/PlayerSheet";
import { useLibrarySearchUi } from "../library/LibrarySearchUiProvider";
import { usePlayback } from "../playback/PlaybackProvider";

const navItems = [
  { to: "/", label: "Home", icon: Home },
  { to: "/library", label: "Library", icon: Library },
  { to: "/playlists", label: "Playlists", icon: ListMusic },
  { to: "/downloads", label: "Cache", icon: Download },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export const AppShell = () => {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const routeQuery = useRouterState({ select: (state) => String(state.location.search.q ?? "") });
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchValue, setSearchValue] = useState(routeQuery);
  const { count, error: searchError, indexing } = useLibrarySearchUi();
  const { currentTrack, explicitQueueTrackIds, playTrack, queue, queueIndex } = usePlayback();
  const hideRightSidebar = pathname === "/downloads";
  const upcomingQueue = queue.slice(queueIndex + 1);
  const explicitQueueIdSet = new Set(explicitQueueTrackIds);

  useEffect(() => {
    setSearchValue(pathname === "/library" ? routeQuery : "");
  }, [pathname, routeQuery]);

  useEffect(() => {
    if (pathname !== "/library") {
      return;
    }

    const handleTypeToSearch = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target?.isContentEditable ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if (isEditable || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleTypeToSearch);
    return () => window.removeEventListener("keydown", handleTypeToSearch);
  }, [pathname]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    void navigate({ to: "/library", search: { q: searchValue.trim() } });
  };

  return (
    <div className={`app-frame ${hideRightSidebar ? "app-frame-downloads" : ""}`}>
      <div className="media-backdrop" />
      <header className="top-bar">
        <div className="flex items-center gap-3">
          <div className="brand-mark">IG</div>
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-[var(--theme-colors-muted)]">
              Indieground
            </p>
            <p className="text-sm text-[var(--theme-colors-foreground)]">
              PWA Player v0.1 shell
            </p>
          </div>
        </div>

        <form className="top-search hidden md:flex" onSubmit={submitSearch}>
          <Search aria-hidden="true" className="top-search-icon" size={18} strokeWidth={2.4} />
          <Input
            ref={searchInputRef}
            aria-label="Search music"
            className="w-full"
            placeholder="Search songs, artists, and albums"
            value={searchValue}
            variant="secondary"
            onChange={(event) => {
              const nextValue = event.target.value;
              setSearchValue(nextValue);
              void navigate({ to: "/library", search: { q: nextValue }, replace: true });
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearchValue("");
                void navigate({ to: "/library", search: { q: "" }, replace: true });
                event.currentTarget.blur();
                return;
              }

              if (event.key === "Enter") {
                event.preventDefault();
                void navigate({ to: "/library", search: { q: searchValue.trim() } });
              }
            }}
          />
          {pathname === "/library" ? (
            <Chip
              className="top-search-status"
              color={searchError ? "danger" : indexing ? "warning" : "default"}
              size="sm"
              title={searchError || undefined}
              variant="soft"
            >
              {searchError ? "Index unavailable" : indexing ? "Indexing" : `${count} ${searchValue.trim() ? "results" : "tracks"}`}
            </Chip>
          ) : null}
        </form>

        <div className="flex items-center gap-2">
          <Button className="theme-icon-button" isIconOnly size="sm" variant="ghost">
            <Bell size={16} />
          </Button>
          <Button className="hidden md:inline-flex" size="sm" variant="secondary">
            <Sparkles size={16} />
            Explore public rail
          </Button>
          <Avatar color="accent" size="sm">
            <Avatar.Fallback>IG</Avatar.Fallback>
          </Avatar>
        </div>
      </header>

      <div className={`content-grid ${hideRightSidebar ? "content-grid-downloads" : ""}`}>
        <aside className="desktop-nav glass-panel hidden lg:flex">
          <nav className="flex flex-col gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to;

              return (
                <Link
                  key={item.to}
                  className={`nav-link ${active ? "nav-link-active" : ""}`}
                  to={item.to}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <Card className="mt-auto w-full gap-4 bg-white/0">
            <Card.Header>
              <Card.Title>Listening mode</Card.Title>
              <Card.Description>
                Playback remains available without sign-in. Sync activates only when the user opts in.
              </Card.Description>
            </Card.Header>
            <Card.Content className="space-y-3">
              <div className="rounded-[20px] border border-[var(--theme-colors-border)] bg-[var(--theme-colors-glass)] p-4">
                <p className="text-xs uppercase tracking-[0.24em] text-[var(--theme-colors-muted)]">
                  Current profile
                </p>
                <p className="mt-2 text-lg font-semibold">{identity.label}</p>
                <p className="mt-1 text-sm text-[var(--theme-colors-muted)]">
                  Public rail browsing, queue persistence, cache budget, and playback stay unlocked.
                </p>
              </div>
            </Card.Content>
          </Card>
        </aside>

        <main className="main-stage">
          <Outlet />
        </main>

        <aside className={`glass-panel hidden xl:flex xl:flex-col ${hideRightSidebar ? "layout-sidebar-hidden" : ""}`}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.24em] text-[var(--theme-colors-muted)]">
                Playing queue
              </p>
              <h2 className="text-xl font-semibold">Up next</h2>
            </div>
            <Button
              aria-label="Open queue"
              className="theme-icon-button"
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => void navigate({ to: "/playlists", search: { id: "queue" } })}
            >
              <ListMusic size={16} />
            </Button>
          </div>

          <div className="queue-sidebar">
            <button
              className="queue-sidebar-current"
              type="button"
              onClick={() => void navigate({ to: "/playlists", search: { id: "queue" } })}
            >
              <img alt="" src={currentTrack.artworkThumbUrl || currentTrack.artworkUrl} />
              <span>
                <small>Now playing</small>
                <strong>{currentTrack.title}</strong>
                <em>{currentTrack.artist}</em>
              </span>
              <Play size={18} fill="currentColor" />
            </button>

            <div className="queue-sidebar-list">
              {upcomingQueue.length ? (
                upcomingQueue.slice(0, 12).map((track, index) => {
                  const explicitIndex = upcomingQueue
                    .slice(0, index + 1)
                    .filter((candidate) => explicitQueueIdSet.has(candidate.id)).length;
                  const explicit = explicitQueueIdSet.has(track.id);

                  return (
                    <button
                      key={`${track.id}:${index}`}
                      className="queue-sidebar-row"
                      type="button"
                      onClick={() => playTrack(track, queue)}
                    >
                      <span className={explicit ? "queue-sidebar-badge" : "queue-sidebar-badge queue-sidebar-badge-natural"}>
                        {explicit ? explicitIndex : index + 1}
                      </span>
                      <span className="min-w-0">
                        <strong>{track.title}</strong>
                        <small>{track.artist}</small>
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="queue-sidebar-empty">
                  <ListPlus size={20} />
                  <p>Add tracks from Library to build a queue.</p>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      <div className={`shell-bottom ${hideRightSidebar ? "shell-bottom-downloads" : ""}`}>
        <MiniPlayer />

        <nav className="mobile-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.to;

            return (
              <Link key={item.to} className={`mobile-nav-link ${active ? "mobile-nav-active" : ""}`} to={item.to}>
                <Icon size={18} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      <PlayerSheet />
    </div>
  );
};
