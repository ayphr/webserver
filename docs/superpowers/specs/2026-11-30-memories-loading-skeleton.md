# Memories Loading Skeleton Design

**Goal:** Center the memories tab loading state and replace plain loading text with a skeleton that previews the real list.

**Approved approach:** Shared skeleton component used by the lazy `Suspense` fallback and the panel's initial load state.

## Requirements

- Header stays at the top in every state; only the body centers loading and empty states.
- Loading body shows five skeleton cards that mirror memory card structure: content lines, metadata line, delete-button placeholder.
- Both loading paths render the same component, so there is one source of truth.
- Skeleton uses existing CSS tokens and a subtle shimmer. Reduced motion disables the shimmer.
- Accessibility: root is `aria-busy="true"`, visual skeleton is hidden with `aria-hidden="true"`, and a screen-reader-only status says `Loading memories…`.
- Loaded list starts below the header. Empty state stays centered in the body.
- No new dependency.
