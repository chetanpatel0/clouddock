/**
 * Public project links used by About → Contribute.
 *
 * Replace `PROJECT_REPOSITORY` with the public GitHub repository URL when it
 * is published. Until then the profile link is a safe, working fallback so the
 * button never sends anyone to a 404 page.
 */
export const PROJECT_PROFILE = 'https://github.com/chetanpatel0';
export const PROJECT_REPOSITORY = PROJECT_PROFILE;
export const PROJECT_ISSUES = PROJECT_REPOSITORY === PROJECT_PROFILE ? PROJECT_PROFILE : `${PROJECT_REPOSITORY}/issues`;
export const PROJECT_CONTRIBUTING =
	PROJECT_REPOSITORY === PROJECT_PROFILE ? PROJECT_PROFILE : `${PROJECT_REPOSITORY}/blob/main/CONTRIBUTING.md`;
