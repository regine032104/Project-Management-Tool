"use client";
import { createContext, useContext } from "react";
import type { WaitingInvite, Workspace } from "@cohivra/shared";

/** The workspaces the signed-in person belongs to, and the one they are looking at. Only exists in online mode. */
export interface Spaces {
  spaces: Workspace[];
  current: Workspace;
  invites: WaitingInvite[];
  choose(id: string): void;
  create(name: string): Promise<void>;
  accept(token: string): Promise<void>;
}
/** Where this device remembers which workspace a person last looked at. */
export const spaceKey = (userId: string) => `cohivra.workspace.${userId}`;
export const SpacesContext = createContext<Spaces | null>(null);
export const useSpaces = () => useContext(SpacesContext);
