import { Tooltip as Primitive } from "radix-ui";
import { createContext, useContext, type ReactNode } from "react";

const HasTooltipProvider = createContext(false);

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <HasTooltipProvider.Provider value={true}>
      <Primitive.Provider delayDuration={250}>{children}</Primitive.Provider>
    </HasTooltipProvider.Provider>
  );
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const hasProvider = useContext(HasTooltipProvider);
  const content = (
    <Primitive.Root>
      <Primitive.Trigger asChild>{children}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content sideOffset={8} collisionPadding={8} className="jdbc-tooltip">
          {label}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
  return hasProvider ? content : <Primitive.Provider delayDuration={250}>{content}</Primitive.Provider>;
}
