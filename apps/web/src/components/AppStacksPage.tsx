import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { AppStackPanel } from "./AppStackPanel";
import { PageEnvironmentSelect, usePageEnvironmentId } from "./PageEnvironmentSelect";
import { SidebarInset } from "./ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "./WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "./WorkspacePageHeader";

/** Every App Stack in an environment, without opening a thread. */
export function AppStacksPage() {
  const gt = useGT();
  const navigate = useNavigate({ from: "/app-stacks" });
  const search = useSearch({ from: "/_chat/app-stacks" });
  const environmentId = usePageEnvironmentId(search.env);

  return (
    <SidebarInset
      {...workspaceAreaProps("app-stacks", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`App Stacks breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              <T>App Stacks</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="min-w-0 flex-1" />
        <div className="[-webkit-app-region:no-drag]" data-workspace-titlebar-controls>
          <PageEnvironmentSelect
            value={environmentId}
            onChange={(env) => void navigate({ search: { env }, replace: true })}
          />
        </div>
      </WorkspacePageHeader>
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col">
        {environmentId === null ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            <T>Connect an environment to see its App Stacks.</T>
          </p>
        ) : (
          <AppStackPanel
            key={environmentId}
            environmentId={environmentId}
            threadRef={null}
            activeThread={null}
            activeProject={null}
            workspaceRoot={null}
            gitCwd={null}
            openPreview={null}
          />
        )}
      </div>
    </SidebarInset>
  );
}
