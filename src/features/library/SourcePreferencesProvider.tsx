import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";
import type { ImportBehaviorPolicy, Source } from "../../domain/models";
import { useLocalLibrary } from "./LocalLibraryProvider";

const STORAGE_KEY = "indieground:source-preferences";

const defaultPolicy: ImportBehaviorPolicy = {
  cacheMode: "smart-cache",
  cellularMode: "ask",
  autoPin: false,
};

type SourcePolicyMap = Record<string, ImportBehaviorPolicy>;
type TrackPolicyMap = Record<string, ImportBehaviorPolicy>;

interface SourcePreferencesContextValue {
  defaultPolicy: ImportBehaviorPolicy;
  sourcePolicies: SourcePolicyMap;
  trackPolicies: TrackPolicyMap;
  updateDefaultPolicy: (patch: Partial<ImportBehaviorPolicy>) => void;
  updateSourcePolicy: (sourceId: string, patch: Partial<ImportBehaviorPolicy>) => void;
  applyPolicyToTracks: (trackIds: string[], policy: ImportBehaviorPolicy) => void;
  clearTrackPolicies: (trackIds: string[]) => void;
  getEffectivePolicyForSource: (sourceId: string) => ImportBehaviorPolicy;
  getEffectivePolicyForTrack: (trackId: string, sourceId: string) => ImportBehaviorPolicy;
  getPolicyPresetLabel: (policy: ImportBehaviorPolicy) => string;
  describeSourceConnection: (source: Source) => string;
}

const SourcePreferencesContext = createContext<SourcePreferencesContextValue | null>(null);

const normalizePolicy = (policy: Partial<ImportBehaviorPolicy> | undefined, fallback: ImportBehaviorPolicy) => ({
  cacheMode: policy?.cacheMode ?? fallback.cacheMode,
  cellularMode: policy?.cellularMode ?? fallback.cellularMode,
  autoPin: policy?.autoPin ?? fallback.autoPin,
});

const presetLabel = (policy: ImportBehaviorPolicy) => {
  if (policy.cacheMode === "keep-offline") {
    return "Keep offline";
  }

  if (policy.cacheMode === "wifi-cache" || policy.cellularMode === "defer") {
    return "Low data";
  }

  if (policy.cacheMode === "stream-only") {
    return "Stream only";
  }

  return "Smart cache";
};

const describeConnection = (source: Source) => {
  switch (source.connectionMode) {
    case "browser-copy":
      return "Copied into browser storage";
    case "mounted-folder":
      return "Mounted from a granted folder handle";
    case "remote-manifest":
      return "Manifest-first remote catalog";
    case "remote-filesystem":
      return "Remote filesystem or bucket source";
    case "device-relay":
      return "Authorized device relay";
    case "youtube":
      return "YouTube adapter source";
    default:
      return source.location;
  }
};

export const policyPresets: Record<string, ImportBehaviorPolicy> = {
  "stream-only": { cacheMode: "stream-only", cellularMode: "ask", autoPin: false },
  "smart-cache": { cacheMode: "smart-cache", cellularMode: "ask", autoPin: false },
  "low-data": { cacheMode: "wifi-cache", cellularMode: "defer", autoPin: false },
  "keep-offline": { cacheMode: "keep-offline", cellularMode: "allow", autoPin: true },
};

export const SourcePreferencesProvider = ({ children }: PropsWithChildren) => {
  const { sources } = useLocalLibrary();
  const [storedDefaultPolicy, setStoredDefaultPolicy] = useState<ImportBehaviorPolicy>(defaultPolicy);
  const [sourcePolicies, setSourcePolicies] = useState<SourcePolicyMap>({});
  const [trackPolicies, setTrackPolicies] = useState<TrackPolicyMap>({});

  useEffect(() => {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<{
        defaultPolicy: Partial<ImportBehaviorPolicy>;
        sourcePolicies: Record<string, Partial<ImportBehaviorPolicy>>;
        trackPolicies: Record<string, Partial<ImportBehaviorPolicy>>;
      }>;

      setStoredDefaultPolicy(normalizePolicy(parsed.defaultPolicy, defaultPolicy));
      setSourcePolicies(
        Object.fromEntries(
          Object.entries(parsed.sourcePolicies ?? {}).map(([sourceId, policy]) => [
            sourceId,
            normalizePolicy(policy, defaultPolicy),
          ]),
        ),
      );
      setTrackPolicies(
        Object.fromEntries(
          Object.entries(parsed.trackPolicies ?? {}).map(([trackId, policy]) => [
            trackId,
            normalizePolicy(policy, defaultPolicy),
          ]),
        ),
      );
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        defaultPolicy: storedDefaultPolicy,
        sourcePolicies,
        trackPolicies,
      }),
    );
  }, [sourcePolicies, storedDefaultPolicy, trackPolicies]);

  const updateDefaultPolicy = useCallback((patch: Partial<ImportBehaviorPolicy>) => {
    setStoredDefaultPolicy((current) => normalizePolicy(patch, current));
  }, []);

  const updateSourcePolicy = useCallback((sourceId: string, patch: Partial<ImportBehaviorPolicy>) => {
    setSourcePolicies((current) => ({
      ...current,
      [sourceId]: normalizePolicy(patch, current[sourceId] ?? storedDefaultPolicy),
    }));
  }, [storedDefaultPolicy]);

  const applyPolicyToTracks = useCallback((trackIds: string[], policy: ImportBehaviorPolicy) => {
    if (!trackIds.length) {
      return;
    }

    setTrackPolicies((current) => {
      const next = { ...current };

      for (const trackId of trackIds) {
        next[trackId] = policy;
      }

      return next;
    });
  }, []);

  const clearTrackPolicies = useCallback((trackIds: string[]) => {
    if (!trackIds.length) {
      return;
    }

    setTrackPolicies((current) => {
      const next = { ...current };

      for (const trackId of trackIds) {
        delete next[trackId];
      }

      return next;
    });
  }, []);

  const getEffectivePolicyForSource = useCallback(
    (sourceId: string) => sourcePolicies[sourceId] ?? storedDefaultPolicy,
    [sourcePolicies, storedDefaultPolicy],
  );

  const getEffectivePolicyForTrack = useCallback(
    (trackId: string, sourceId: string) => trackPolicies[trackId] ?? sourcePolicies[sourceId] ?? storedDefaultPolicy,
    [sourcePolicies, storedDefaultPolicy, trackPolicies],
  );

  const value = useMemo<SourcePreferencesContextValue>(
    () => ({
      defaultPolicy: storedDefaultPolicy,
      sourcePolicies,
      trackPolicies,
      updateDefaultPolicy,
      updateSourcePolicy,
      applyPolicyToTracks,
      clearTrackPolicies,
      getEffectivePolicyForSource,
      getEffectivePolicyForTrack,
      getPolicyPresetLabel: presetLabel,
      describeSourceConnection: describeConnection,
    }),
    [
      applyPolicyToTracks,
      clearTrackPolicies,
      getEffectivePolicyForSource,
      getEffectivePolicyForTrack,
      sourcePolicies,
      storedDefaultPolicy,
      trackPolicies,
      updateDefaultPolicy,
      updateSourcePolicy,
    ],
  );

  return <SourcePreferencesContext.Provider value={value}>{children}</SourcePreferencesContext.Provider>;
};

export const useSourcePreferences = () => {
  const context = useContext(SourcePreferencesContext);

  if (!context) {
    throw new Error("useSourcePreferences must be used within SourcePreferencesProvider");
  }

  return context;
};
