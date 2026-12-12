import { ApiOutlined } from "@ant-design/icons";
import { providerIcon } from "../../lib/llm-providers";

export function ProviderIcon({ id, size = 16 }: { id: string; size?: number }) {
  const icon = providerIcon(id);
  if (icon === null) {
    return <ApiOutlined className="text-muted-foreground" aria-hidden="true" />;
  }
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={icon.color ? undefined : "currentColor"}
      className={icon.color ? undefined : "text-muted-foreground"}
    >
      <use href={`/provider-icons.svg#${icon.symbol}`} />
    </svg>
  );
}
