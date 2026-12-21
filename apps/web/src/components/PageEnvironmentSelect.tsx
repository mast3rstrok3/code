import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";

/** The environment a page shows: the one named in its URL if connected, else the primary one. */
export function usePageEnvironmentId(requested: EnvironmentId | undefined): EnvironmentId | null {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  if (requested && environments.some((environment) => environment.environmentId === requested)) {
    return requested;
  }
  return primaryEnvironmentId ?? environments[0]?.environmentId ?? null;
}

/** Picks the page's environment; hidden while only one is connected. */
export function PageEnvironmentSelect(props: {
  readonly value: EnvironmentId | null;
  readonly onChange: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  if (environments.length < 2) return null;
  const selected = environments.find((environment) => environment.environmentId === props.value);
  return (
    <Select
      value={props.value ?? ""}
      onValueChange={(value) => {
        const match = environments.find((environment) => environment.environmentId === value);
        if (match) props.onChange(match.environmentId);
      }}
    >
      <SelectTrigger
        aria-label={gt`Environment`}
        size="compact"
        variant="ghost"
        className="w-auto min-w-0"
      >
        <SelectValue>{selected?.label ?? gt`Environment`}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {environments.map((environment) => (
          <SelectItem key={environment.environmentId} value={environment.environmentId}>
            {environment.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
