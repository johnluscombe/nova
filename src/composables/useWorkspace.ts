import { ref } from "vue";
import type { WorkspaceInfo } from "@/types/workspace-document";

export const activeWorkspace = ref<WorkspaceInfo | null>(null);
