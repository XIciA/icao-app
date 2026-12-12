import { createContext } from 'react';

export type QuestionBankAssetResolver = (path: string) => Promise<string | undefined>;

/** Platform-neutral identity: both native and Web consumers share this provider. */
export const QuestionBankAssetResolverContext = createContext<QuestionBankAssetResolver | undefined>(undefined);
