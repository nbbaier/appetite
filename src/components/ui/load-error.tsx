import { cn } from "../../lib/utils";
import { Button } from "./button";

interface LoadErrorProps {
  className?: string;
  message: string;
  onRetry: () => void;
}

export function LoadError({ className, message, onRetry }: LoadErrorProps) {
  return (
    <div className={cn("text-center sm:text-left", className)} role="alert">
      <p className="font-medium">{message}</p>
      <p className="mb-4 text-muted-foreground text-sm">
        Check your connection, then try again.
      </p>
      <Button onClick={onRetry} variant="outline">
        Try again
      </Button>
    </div>
  );
}
