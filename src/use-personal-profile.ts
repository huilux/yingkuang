import { createContext, useState } from "react";
import type { PhotoAsset } from "./types";
import { emptyPersonalProfile, parsePersonalProfile, personalProfileKey, type PersonalProfile } from "./personal-profile";
export const PersonalProfileContext = createContext<PhotoAsset["profile"]>(undefined);

export function usePersonalProfile() {
  const [initial] = useState(() => {
    try { return { profile: parsePersonalProfile(localStorage.getItem(personalProfileKey)), error: "" }; }
    catch (error) { return { profile: emptyPersonalProfile(), error: String(error) }; }
  });
  const [profile, setProfile] = useState(initial.profile);
  const [error, setError] = useState(initial.error);
  function save(next: PersonalProfile) {
    if (error) throw new Error(error);
    const source = JSON.stringify(next);
    parsePersonalProfile(source);
    // Persist first; a quota failure must leave both the live and saved library intact.
    localStorage.setItem(personalProfileKey, source);
    setProfile(structuredClone(next));
  }
  function reset() { localStorage.removeItem(personalProfileKey); setProfile(emptyPersonalProfile()); setError(""); }
  return { profile, error, save, reset };
}
