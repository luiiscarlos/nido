import React from 'react';

/** Ids of the occurrences the event search matched; null while nothing is being searched. */
export const SearchMatchContext = React.createContext<Set<string> | null>(null);
