import {
  CheckIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import {
  DEFAULT_WORKSPACE_USER_ID,
  type GithubOwnerTokenVerification,
  type WorkspaceUser,
} from "@t3tools/contracts";

import {
  getClientSettings,
  updateClientSettings,
  usePrimarySettings,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import {
  addWorkspaceUserGithubOwnerToken,
  canRemoveWorkspaceUser,
  clearWorkspaceUserGithubPersonalAccessToken,
  createWorkspaceUser,
  githubFineGrainedTokenUrl,
  githubOwnerTokenValidationMessage,
  removeWorkspaceUser,
  removeWorkspaceUserGithubOwnerToken,
  renameWorkspaceUser,
  replaceWorkspaceUserGithubOwnerToken,
  validateAddGithubOwnerToken,
  validateAddWorkspaceUser,
  validateRenameWorkspaceUser,
  workspaceUserDisplayNameMessage,
  workspaceUserGithubTokenCount,
} from "@t3tools/shared/workspaceUserSettings";

function GithubTokenLink({ owner, children }: { owner?: string; children: string }) {
  return (
    <a
      href={githubFineGrainedTokenUrl(owner)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-w-0 items-center gap-1 rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="truncate">{children}</span>
      <ExternalLinkIcon className="size-3 shrink-0" aria-hidden />
    </a>
  );
}

/** Asks the server to check an owner token with GitHub before it is saved. */
function useVerifyGithubOwnerToken() {
  const environmentId = usePrimaryEnvironmentId();
  const verify = useAtomCommand(serverEnvironment.verifyGithubOwnerToken, {
    reportFailure: false,
  });
  return async (
    owner: string,
    personalAccessToken: string,
  ): Promise<GithubOwnerTokenVerification> => {
    if (!environmentId) {
      return { valid: false, message: "Connect to the server to check the token." };
    }
    const result = await verify({ environmentId, input: { owner, personalAccessToken } });
    return result._tag === "Success"
      ? result.value
      : { valid: false, message: "Could not check the token. Try again." };
  };
}

/** This device stops acting as or viewing a removed user; other devices fall back on their own. */
function forgetRemovedWorkspaceUserLocally(userId: WorkspaceUser["id"]): void {
  const { activeWorkspaceUserId, activeWorkspaceUserView } = getClientSettings();
  const actingAsUser = activeWorkspaceUserId === userId;
  const viewingUser =
    activeWorkspaceUserView.kind === "user" && activeWorkspaceUserView.userId === userId;
  if (!actingAsUser && !viewingUser) {
    return;
  }
  void updateClientSettings({
    ...(actingAsUser ? { activeWorkspaceUserId: DEFAULT_WORKSPACE_USER_ID } : {}),
    ...(viewingUser ? { activeWorkspaceUserView: { kind: "all" } } : {}),
  });
}

function updateWorkspaceUserArray(
  nextUsers: ReadonlyArray<WorkspaceUser> | null,
  onWorkspaceUsersChange: (users: ReadonlyArray<WorkspaceUser>) => void,
): void {
  if (nextUsers) {
    onWorkspaceUsersChange(nextUsers);
  }
}

function WorkspaceUserSettingsRow({
  user,
  workspaceUsers,
  onWorkspaceUsersChange,
}: {
  readonly user: WorkspaceUser;
  readonly workspaceUsers: ReadonlyArray<WorkspaceUser>;
  readonly onWorkspaceUsersChange: (users: ReadonlyArray<WorkspaceUser>) => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const hasOwnerlessToken = Boolean(user.github.personalAccessTokenRedacted);
  const ownerTokens = user.github.ownerTokens ?? [];
  const tokenCount = workspaceUserGithubTokenCount(user);
  const renameValidation = validateRenameWorkspaceUser({ user, displayName, workspaceUsers });
  const renameMessage = workspaceUserDisplayNameMessage(renameValidation);

  const [savedDisplayName, setSavedDisplayName] = useState(user.displayName);
  if (savedDisplayName !== user.displayName) {
    setSavedDisplayName(user.displayName);
    setDisplayName(user.displayName);
  }

  const handleRename = () => {
    const nextUsers = renameWorkspaceUser(workspaceUsers, user.id, displayName);
    updateWorkspaceUserArray(nextUsers, onWorkspaceUsersChange);
  };

  const handleRemove = async () => {
    const confirmed = await ensureLocalApi()
      .dialogs.confirm(
        `Remove ${user.displayName}?\nTheir GitHub tokens are deleted. Their threads and projects stay and show under All users. Adding a user with the same name gives them back.`,
        { variant: "destructive" },
      )
      .catch(() => false);
    if (!confirmed) {
      return;
    }
    const nextUsers = removeWorkspaceUser(workspaceUsers, user.id);
    if (nextUsers) {
      onWorkspaceUsersChange(nextUsers);
      forgetRemovedWorkspaceUserLocally(user.id);
    }
  };

  return (
    <div className="grid gap-3 border-t border-border/60 px-4 py-3.5 first:border-t-0 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">
              {user.displayName}
            </span>
            <Badge variant={tokenCount > 0 ? "success" : "secondary"} size="sm">
              {tokenCount === 0
                ? "No GitHub token"
                : `${tokenCount} GitHub ${tokenCount === 1 ? "token" : "tokens"}`}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground/80">
            Stable user id <code className="text-2xs">{user.id}</code>
          </p>
        </div>
        {canRemoveWorkspaceUser(user) ? (
          <Button
            type="button"
            size="sm"
            variant="destructive-outline"
            onClick={() => void handleRemove()}
          >
            <Trash2Icon className="size-3.5" />
            Remove user
          </Button>
        ) : (
          <Badge variant="secondary" size="sm">
            Main user
          </Badge>
        )}
      </div>

      <form
        className="grid gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (renameValidation.valid) {
            handleRename();
          }
        }}
      >
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Input
            size="sm"
            value={displayName}
            aria-label={`${user.displayName} display name`}
            aria-invalid={renameMessage ? true : undefined}
            onChange={(event) => setDisplayName(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!renameValidation.valid}>
            <CheckIcon className="size-3.5" />
            Rename
          </Button>
        </div>
        {renameMessage ? <p className="text-2xs text-destructive">{renameMessage}</p> : null}
      </form>

      {ownerTokens.map((token) => (
        <OwnerTokenRow
          key={token.owner}
          owner={token.owner}
          label={`${user.displayName} GitHub token for ${token.owner}`}
          onReplace={(value) =>
            replaceWorkspaceUserGithubOwnerToken(workspaceUsers, user.id, token.owner, value)
          }
          onRemove={() => removeWorkspaceUserGithubOwnerToken(workspaceUsers, user.id, token.owner)}
          onWorkspaceUsersChange={onWorkspaceUsersChange}
        />
      ))}

      {hasOwnerlessToken ? (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Older token without an owner.</span> It is
            used for repositories no owner token covers. Add it again under its owner, then remove
            it here.
          </p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              updateWorkspaceUserArray(
                clearWorkspaceUserGithubPersonalAccessToken(workspaceUsers, user.id),
                onWorkspaceUsersChange,
              )
            }
          >
            <XIcon className="size-3.5" />
            Remove
          </Button>
        </div>
      ) : null}

      <AddGithubOwnerTokenForm
        user={user}
        workspaceUsers={workspaceUsers}
        onWorkspaceUsersChange={onWorkspaceUsersChange}
      />
    </div>
  );
}

function OwnerTokenRow({
  owner,
  label,
  onReplace,
  onRemove,
  onWorkspaceUsersChange,
}: {
  readonly owner: string;
  readonly label: string;
  readonly onReplace: (token: string) => ReadonlyArray<WorkspaceUser> | null;
  readonly onRemove: () => ReadonlyArray<WorkspaceUser> | null;
  readonly onWorkspaceUsersChange: (users: ReadonlyArray<WorkspaceUser>) => void;
}) {
  const [tokenDraft, setTokenDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifyToken = useVerifyGithubOwnerToken();
  const trimmedToken = tokenDraft.trim();

  const handleReplace = async () => {
    setChecking(true);
    const verification = await verifyToken(owner, trimmedToken);
    setChecking(false);
    if (!verification.valid) {
      setError(verification.message);
      return;
    }
    const nextUsers = onReplace(trimmedToken);
    updateWorkspaceUserArray(nextUsers, onWorkspaceUsersChange);
    if (nextUsers) {
      setTokenDraft("");
    }
  };

  return (
    <form
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmedToken.length > 0 && !checking) {
          void handleReplace();
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto_auto] sm:items-center">
        <span className="truncate text-xs font-medium text-foreground">{owner}</span>
        <Input
          size="sm"
          type="password"
          value={tokenDraft}
          autoComplete="off"
          aria-label={label}
          placeholder="Paste a new token to replace it"
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setTokenDraft(event.target.value);
            setError(null);
          }}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={trimmedToken.length === 0 || checking}
        >
          <KeyRoundIcon className="size-3.5" />
          {checking ? "Checking…" : "Replace"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => updateWorkspaceUserArray(onRemove(), onWorkspaceUsersChange)}
        >
          <XIcon className="size-3.5" />
          Remove
        </Button>
      </div>
      {error ? <p className="text-2xs text-destructive">{error}</p> : null}
    </form>
  );
}

function AddGithubOwnerTokenForm({
  user,
  workspaceUsers,
  onWorkspaceUsersChange,
}: {
  readonly user: WorkspaceUser;
  readonly workspaceUsers: ReadonlyArray<WorkspaceUser>;
  readonly onWorkspaceUsersChange: (users: ReadonlyArray<WorkspaceUser>) => void;
}) {
  const [owner, setOwner] = useState("");
  const [tokenDraft, setTokenDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const verifyToken = useVerifyGithubOwnerToken();
  const validation = validateAddGithubOwnerToken(user, owner, tokenDraft);
  const message = githubOwnerTokenValidationMessage(validation) ?? verificationError;

  const handleAdd = async (candidate: { owner: string; personalAccessToken: string }) => {
    setChecking(true);
    const verification = await verifyToken(candidate.owner, candidate.personalAccessToken);
    setChecking(false);
    if (!verification.valid) {
      setVerificationError(verification.message);
      return;
    }
    const nextUsers = addWorkspaceUserGithubOwnerToken(
      workspaceUsers,
      user.id,
      verification.owner,
      candidate.personalAccessToken,
    );
    updateWorkspaceUserArray(nextUsers, onWorkspaceUsersChange);
    if (nextUsers) {
      setOwner("");
      setTokenDraft("");
    }
  };

  return (
    <form
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (validation.valid && !checking) {
          void handleAdd(validation);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
        <Input
          size="sm"
          value={owner}
          autoComplete="off"
          aria-label={`${user.displayName} GitHub token owner`}
          aria-invalid={message ? true : undefined}
          placeholder="GitHub user or organization"
          onChange={(event) => {
            setOwner(event.target.value);
            setVerificationError(null);
          }}
        />
        <Input
          size="sm"
          type="password"
          value={tokenDraft}
          autoComplete="off"
          aria-label={`${user.displayName} GitHub token for owner`}
          placeholder="Token for its repositories"
          onChange={(event) => {
            setTokenDraft(event.target.value);
            setVerificationError(null);
          }}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!validation.valid || checking}>
          <PlusIcon className="size-3.5" />
          {checking ? "Checking…" : "Add token"}
        </Button>
      </div>
      {message ? <p className="text-2xs text-destructive">{message}</p> : null}
      <div className="grid gap-1 text-2xs text-muted-foreground">
        <p>
          {validation.valid || validation.reason === "blank-token" ? (
            <GithubTokenLink owner={owner}>
              {`Create a fine-grained token for ${owner.trim()}`}
            </GithubTokenLink>
          ) : (
            <GithubTokenLink>Create a fine-grained token for your account</GithubTokenLink>
          )}
        </p>
        <p>
          The link selects Contents, Pull requests, and Workflows (read and write) and Commit
          statuses and Actions (read). Choose the repositories yourself, since GitHub cannot
          pre-select them. Add Issues if agents work with issues.
        </p>
      </div>
    </form>
  );
}

function AddWorkspaceUserRow({
  workspaceUsers,
  onWorkspaceUsersChange,
}: {
  readonly workspaceUsers: ReadonlyArray<WorkspaceUser>;
  readonly onWorkspaceUsersChange: (users: ReadonlyArray<WorkspaceUser>) => void;
}) {
  const [displayName, setDisplayName] = useState("");
  const validation = validateAddWorkspaceUser(displayName, workspaceUsers);
  const message = displayName.length > 0 ? workspaceUserDisplayNameMessage(validation) : null;

  const handleAddUser = () => {
    const user = createWorkspaceUser(displayName, workspaceUsers);
    if (!user) {
      return;
    }
    onWorkspaceUsersChange([...workspaceUsers, user]);
    setDisplayName("");
  };

  return (
    <form
      className="grid gap-1.5 border-t border-border/60 px-4 py-3.5 sm:px-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (validation.valid) {
          handleAddUser();
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Input
          size="sm"
          value={displayName}
          aria-label="New workspace user display name"
          aria-invalid={message ? true : undefined}
          placeholder="New workspace user"
          onChange={(event) => setDisplayName(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!validation.valid}>
          <PlusIcon className="size-3.5" />
          Add user
        </Button>
      </div>
      {message ? <p className="text-2xs text-destructive">{message}</p> : null}
    </form>
  );
}

export function UsersSettingsPanel() {
  const workspaceUsers = usePrimarySettings((settings) => settings.workspaceUsers);
  const updateSettings = useUpdatePrimarySettings();
  const updateWorkspaceUsers = (users: ReadonlyArray<WorkspaceUser>) => {
    updateSettings({ workspaceUsers: [...users] });
  };

  return (
    <SettingsPageContainer>
      <p className="px-4 text-sm text-muted-foreground sm:px-5">
        Choose your user in the sidebar before starting a thread. Each thread keeps its owner when
        you switch users or view someone else's threads. Every user, including the main user, needs
        a name and a valid GitHub token before running an agent. Commits use the name entered here.
        Pushes and pull requests use that user's token. A fine-grained token covers one GitHub user
        or organization, so add one per owner. Threads use the token whose owner matches the
        project's GitHub remote.
      </p>
      <SettingsSection title="Users">
        {workspaceUsers.map((user) => (
          <WorkspaceUserSettingsRow
            key={user.id}
            user={user}
            workspaceUsers={workspaceUsers}
            onWorkspaceUsersChange={updateWorkspaceUsers}
          />
        ))}
        <AddWorkspaceUserRow
          workspaceUsers={workspaceUsers}
          onWorkspaceUsersChange={updateWorkspaceUsers}
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
