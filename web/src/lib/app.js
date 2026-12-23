"use client";

import { createContext, useContext } from "react";

export const AppContext = createContext(null);
/** user, apiKey, go(page), openTopic(name), findClips(links) */
export const useApp = () => useContext(AppContext);
