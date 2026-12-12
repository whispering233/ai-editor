export function OverviewStatusRow({ items }: { items: string[] }) {
  return (
    <p className="text-xs tabular-nums text-muted-foreground">{items.join(" · ")}</p>
  );
}
