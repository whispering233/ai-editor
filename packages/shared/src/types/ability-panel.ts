export interface AbilityPanelNode {
  name: string;
  value?: string | number;
  children?: AbilityPanelNode[];
}

export interface AbilityPanelLeaf {
  path: string;
  name: string;
  value?: string | number;
}
