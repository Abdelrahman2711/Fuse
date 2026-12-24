import { TriangleAlert } from 'lucide-react';

interface ErrorNoteProps {
  message: string;
  /** Leave out when the control that failed is itself the way to try again. */
  onRetry?: () => void;
  className?: string;
}

export function ErrorNote({ message, onRetry, className = '' }: ErrorNoteProps) {
  return (
    <div role="alert" className={`flex items-start gap-2 text-sm text-ink ${className}`}>
      <TriangleAlert className="mt-0.5 shrink-0" />
      <div className="min-w-0 space-y-2">
        <p className="break-words">{message}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="btn">
            Retry
          </button>
        )}
      </div>
    </div>
  );
}
