export const publishActionsPurpose = 'publish-actions';
export const publishTaggedReleasePurpose = 'publish-tagged-release';
export const tokenPurposes = [publishActionsPurpose, publishTaggedReleasePurpose] as const;
export type TokenPurpose = (typeof tokenPurposes)[number];
