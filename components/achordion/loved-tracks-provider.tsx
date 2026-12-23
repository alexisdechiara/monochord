"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type LovedTracksContextValue = {
  isLoved: (mbid: string | null | undefined) => boolean;
  setLoved: (mbid: string, score: 0 | 1 | -1) => void;
};

const LovedTracksContext = createContext<LovedTracksContextValue | null>(null);

/**
 * Which recordings the owner loves, for the hearts and the ⋮ menus.
 *
 * `loved` comes unawaited from the server layout, so no page waits for
 * ListenBrainz because of it. What the owner clicks goes on top of that
 * list: it wins over an answer that may be a minute old, and a click
 * made before the list arrived isn't lost when it does.
 */
export function LovedTracksProvider({
  loved,
  children,
}: {
  /** Recording MBIDs (MSIDs for tracks without one), or null when ListenBrainz couldn't say. */
  loved: Promise<string[] | null>;
  children: ReactNode;
}) {
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set());
  const [clicked, setClicked] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  useEffect(() => {
    let current = true;
    loved.then(
      (mbids) => {
        if (current && mbids) setKnown(new Set(mbids));
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [loved]);

  const isLoved = useCallback(
    (mbid: string | null | undefined) => !!mbid && (clicked.get(mbid) ?? known.has(mbid)),
    [clicked, known],
  );

  const setLoved = useCallback((mbid: string, score: 0 | 1 | -1) => {
    setClicked((prev) => new Map(prev).set(mbid, score === 1));
  }, []);

  const value = useMemo(() => ({ isLoved, setLoved }), [isLoved, setLoved]);

  return <LovedTracksContext.Provider value={value}>{children}</LovedTracksContext.Provider>;
}

/**
 * Returns isLoved/setLoved bound to the nearest LovedTracksProvider.
 *
 * Falls back to no-ops when no provider is mounted (e.g. signed-out trees),
 * so the hook is safe to call from anywhere without try/catch.
 */
export function useLoved(): LovedTracksContextValue {
  const ctx = useContext(LovedTracksContext);
  return (
    ctx ?? {
      isLoved: () => false,
      setLoved: () => {},
    }
  );
}
