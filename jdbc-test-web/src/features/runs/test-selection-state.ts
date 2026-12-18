import { useState } from "react";
import type { Catalog, CatalogScenario, DataSourceProviders } from "@/types/api";

export interface InitialSelectionPreset {
  key: string;
  scenarios?: string[];
  excluded?: string[];
}

export function reconcileSelection(previous: CatalogScenario[], selected: Set<string>, next: CatalogScenario[]) {
  const known = new Set(previous.map(item => item.id));
  return new Set(next.filter(item => !known.has(item.id) || selected.has(item.id)).map(item => item.id));
}

function resolveInitialSelection(catalog: Catalog, preset: InitialSelectionPreset) {
  const available = new Set(catalog.scenarios.map(item => item.id));
  if (preset.scenarios?.length) {
    const selected = new Set(preset.scenarios.filter(id => available.has(id)));
    const removed = preset.scenarios.filter(id => !available.has(id)).length;
    return { selected, removed };
  }
  if (preset.excluded?.length) {
    const excluded = new Set(preset.excluded);
    return {
      selected: new Set(catalog.scenarios.filter(item => !excluded.has(item.id)).map(item => item.id)),
      removed: 0,
    };
  }
  return { selected: new Set(catalog.scenarios.map(item => item.id)), removed: 0 };
}

export function useTestSelection(catalog: Catalog | undefined, initial?: InitialSelectionPreset) {
  const [state, setState] = useState<{
    catalog?: Catalog;
    appliedPresetKey?: string;
    selected: Set<string>;
    removed: number;
  }>({ selected: new Set(), removed: 0 });
  if (catalog && (state.catalog !== catalog || (initial && state.appliedPresetKey !== initial.key))) {
    if (initial && state.appliedPresetKey !== initial.key) {
      const resolved = resolveInitialSelection(catalog, initial);
      setState({ catalog, appliedPresetKey: initial.key, selected: resolved.selected, removed: resolved.removed });
    } else {
      const available = new Set(catalog.scenarios.map(item => item.id));
      setState({
        catalog,
        appliedPresetKey: state.appliedPresetKey,
        selected: reconcileSelection(state.catalog?.scenarios ?? [], state.selected, catalog.scenarios),
        removed: [...state.selected].filter(id => !available.has(id)).length,
      });
    }
  }
  return { selected: state.selected, removed: state.removed,
    setSelected: (selected: Set<string>) => setState(previous => ({ ...previous, selected })) };
}

export function missingPrerequisites(item: CatalogScenario, providers?: DataSourceProviders) {
  const configured: Record<string, boolean> = { data_source: !!providers?.dataSource,
    connection_pool: !!providers?.connectionPoolDataSource, xa_data_source: !!providers?.xaDataSource };
  return (item.executionPrerequisites ?? []).filter(value => value.startsWith("provider:") && !configured[value.slice(9)]);
}
