/** `dotnet pack` builds nothing for a project that sets GeneratePackageOnBuild, and then fails on the missing files. */
export const nugetPackOptions = ['--configuration', 'Release', '-p:GeneratePackageOnBuild=false'];
