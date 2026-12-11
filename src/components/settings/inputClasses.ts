/** Shared text-input styling for the settings forms. */
export const inputClasses = (hasError?: boolean) =>
  `w-full px-4 py-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-primary transition-all bg-surface-sunken border text-fg ${
    hasError ? 'border-accent-danger' : 'border-border-subtle'
  }`;
