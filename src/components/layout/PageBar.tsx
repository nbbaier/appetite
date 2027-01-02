import type React from "react";
import { cn } from "../../lib/utils";

interface PageBarProps extends React.ComponentProps<"div"> {
  title: string;
}

/**
 * The title of a page and its main button. Stays in view, as wide as the page.
 * Notifications open below it: see --page-bar-height in index.css.
 */
export function PageBar({
  children,
  className,
  title,
  ...props
}: PageBarProps) {
  return (
    <div
      className={cn(
        "sticky top-0 z-sticky -mx-4 -mt-2 mb-0 flex h-14 items-center justify-between gap-3 bg-background px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
        className
      )}
      data-page-bar
      {...props}
    >
      <h1 className="truncate font-bold text-gray-900 text-xl sm:text-2xl lg:text-3xl">
        {title}
      </h1>
      {children}
    </div>
  );
}
