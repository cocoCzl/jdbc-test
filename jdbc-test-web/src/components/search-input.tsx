import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";
import { Input } from "./ui/input";
import { cn } from "@/lib/utils";
import "./search-input.scss";

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn("jdbc-search-input", className)}>
      <Search className="jdbc-search-icon" aria-hidden="true" />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        className="jdbc-search-field"
      />
      {value ? (
        <button
          type="button"
          className="jdbc-search-clear"
          aria-label={t("search.clear")}
          onClick={() => onChange("")}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
