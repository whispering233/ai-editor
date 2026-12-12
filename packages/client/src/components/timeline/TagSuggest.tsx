interface TagSuggestProps {
  suggestions: string[];
  visible: boolean;
  onPick: (tag: string) => void;
}

export function TagSuggest({ suggestions, visible, onPick }: TagSuggestProps) {
  if (!visible || suggestions.length === 0) return null;
  return (
    <div className="mt-1 overflow-hidden rounded-md border border-border bg-card">
      {suggestions.map((tag) => (
        <button
          key={tag}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(tag)}
          className="block w-full cursor-pointer px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {tag}
        </button>
      ))}
    </div>
  );
}
