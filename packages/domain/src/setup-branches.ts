export const onboardingBranch = 'automation/onboarding';
export const updateBranch = 'automation/setup-update';
export const setupBranches = [onboardingBranch, updateBranch] as const;
export type SetupBranch = (typeof setupBranches)[number];
export function isSetupBranch(ref: string): ref is SetupBranch {
	return setupBranches.some(branch => branch === ref);
}
