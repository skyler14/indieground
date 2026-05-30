import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { LocalLibraryProvider } from "../features/library/LocalLibraryProvider";
import { SourcePreferencesProvider } from "../features/library/SourcePreferencesProvider";
import { queryClient } from "./query-client";
import { router } from "./router";
import { PlaybackProvider } from "../features/playback/PlaybackProvider";
import { buildThemeCss } from "../theme/app-theme";

export const App = () => {
  return (
    <>
      <style>{buildThemeCss()}</style>
      <QueryClientProvider client={queryClient}>
        <LocalLibraryProvider>
          <SourcePreferencesProvider>
            <PlaybackProvider>
              <RouterProvider context={{ queryClient }} router={router} />
            </PlaybackProvider>
          </SourcePreferencesProvider>
        </LocalLibraryProvider>
      </QueryClientProvider>
    </>
  );
};
