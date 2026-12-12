import { z } from 'zod';
import { ImmutableDesktopPackageDescriptorSchema } from './immutable-artifact.js';

const version = '0.4.6';
const release = `https://github.com/VelornLabs/velorn/releases/download/v${version}`;
const artifacts = [
  {
    packageType: 'appimage',
    platform: { os: 'linux', arch: 'x64' },
    source: {
      url: `${release}/Velorn-${version}-linux-x86_64.AppImage`,
      sizeBytes: 419_967_064,
      sha256: 'c8ec998c3e88b2c55023006e3481afacdfe0423a22bb7cdea0a1ec513d8c2501',
    },
  },
  {
    packageType: 'dmg',
    platform: { os: 'darwin', arch: 'arm64' },
    source: {
      url: `${release}/Velorn-${version}-mac-arm64.dmg`,
      sizeBytes: 401_611_051,
      sha256: '9e6b9c20fc4af40c70c021966d586d971d0cc4f158e7f95d18d1559fe23b1d44',
    },
  },
  {
    packageType: 'dmg',
    platform: { os: 'darwin', arch: 'x64' },
    source: {
      url: `${release}/Velorn-${version}-mac-x64.dmg`,
      sizeBytes: 422_673_179,
      sha256: '067bfb918b5e852ae01e735270182df746522b0233c1f715f67287a6190c33b6',
    },
  },
].map(artifact => ImmutableDesktopPackageDescriptorSchema.parse({ schemaVersion: 1, id: 'velorn', version, ...artifact }));

const EligibilitySchema = z.strictObject({
  os: z.string(),
  arch: z.string(),
  profile: z.string(),
  headless: z.boolean(),
  restricted: z.boolean(),
});

export function selectVelornDesktopRelease(input: unknown) {
  const target = EligibilitySchema.parse(input);
  if (target.headless) return { status: 'skipped', reason: 'headless' } as const;
  if (target.restricted) return { status: 'skipped', reason: 'restricted' } as const;
  if (target.profile !== 'Standard-Desktop' && target.profile !== 'Full-Desktop') {
    return { status: 'skipped', reason: 'profile' } as const;
  }
  const artifact = artifacts.find(({ platform }) => platform.os === target.os && platform.arch === target.arch);
  if (!artifact) return { status: 'skipped', reason: 'unsupported-platform' } as const;
  return { status: 'selected', descriptor: ImmutableDesktopPackageDescriptorSchema.parse(artifact) } as const;
}
