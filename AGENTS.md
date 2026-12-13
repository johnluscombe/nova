### Python Standards

- Use strict type hints (`typing` / built-in generics) on all functions and methods.
- Validate all external payloads and IPC/HTTP schemas with Pydantic v2 models.
- Keep route handlers thin; isolate business logic in dedicated service modules.

### Vue, Quasar & TypeScript Standards

- **Spacing & Readability**
    - Include **one blank line** between methods, functions, variables, computed properties, watchers, and lifecycle hooks in most cases, except for the exceptions below.
        - No blank lines between import statements, except after the last one.
        - Related one-line variables, computed properties, watchers, and lifecycle hooks may be grouped together without a blank line.
    - Order the imports like this:
        - Imports from built-in libraries, such as Node libraries, or math.
        - Imports from third-party libraries not written by us.
        - Imports from third-party libraries written by us, such as nova-plugin-sdk.
        - Imports from other locations within the same repository.
    - Avoid magic numbers, using constants declared within the file if they are only used within that file, or constants declared in a constants file if they are used in multiple files.
        - Apply the same logic with static strings as well.
    - Prefer short but frequent functions, rather than longer and fewer.
    - Avoid multi-line ternaries - either use full conditional or separate variables.
    - Separate logical blocks inside functions (variable setup, validation, API/IPC calls, return statements) with one blank line.
    - Never compress code or omit blank lines between declarations.
- **Documentation (JSDoc):**
    - Write a JSDoc (`/** ... */`) comment above every exported function, composable, Pinia store action, TypeScript interface, and Electron IPC handler.
    - Document every parameter with `@param` and every non-void return value with `@returns` so `oxlint` JSDoc checks pass.
    - Add brief inline comments explaining _why_ non-obvious logic or workarounds exist.
- **Vue & TypeScript Rules:**
    - Always use Vue 3 Composition API with `<script setup lang="ts">`. Do not write Options API components.
    - Order `<script setup>` blocks consistently: imports -> props/emits -> refs/reactive state -> computed -> watchers -> methods -> lifecycle hooks.
    - Use TypeScript strict mode; avoid `any` (use `unknown` with type guards instead).
    - Prefer Quasar UI components (`q-btn`, `q-input`, `q-table`, etc.) and Quasar utility classes over custom CSS.

### Golden Example (Follow This Spacing & JSDoc Style)

```ts
/**
 * Fetches user profile data from the local Python backend via Electron IPC.
 * @param userId - Unique identifier of the user to load.
 * @returns The resolved user profile object.
 */
export async function fetchUserProfile(userId: string): Promise<UserProfile> {
    if (!userId.trim()) {
        throw new Error("User ID is required");
    }

    const response = await window.electronApi.invoke<UserProfile>("user:get", {
        userId
    });

    return response;
}
```
