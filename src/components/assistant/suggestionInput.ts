export const shouldAcceptSuggestionOnTab = (
  key: string,
  visible: boolean,
  isComposing = false,
): boolean => key === 'Tab' && visible && !isComposing;
