export interface PortRange {
  base: number;
  attempts: number;
}

export const PORT_RANGES = {
  desktop: { base: 3456, attempts: 20 },
  web: { base: 3500, attempts: 20 },
  dev: { base: 3520, attempts: 1 },
} as const satisfies Record<string, PortRange>;
