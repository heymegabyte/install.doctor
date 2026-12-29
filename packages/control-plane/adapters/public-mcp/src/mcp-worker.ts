// Read-only, optional MCP adapter. The production Worker does not import or mount this factory.
import { z } from 'zod';
import {
  createMcpWorker,
  type McpTool,
  type McpToolResult,
} from '@theme.tools/mcp-worker';

export const MCP_ENDPOINT = 'https://install.doctor/mcp';
export const INSTALL_COMMAND =
  'curl -fsSL https://app.install.doctor/start | bash';

// Static Worker inputs. The catalog test compares them to the checkout, including the hook list.
export const INSTALLER_PREFERENCE: Readonly<Record<string, readonly string[]>> =
  {
    apk: [
      'apk',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'script',
      'binary',
    ],
    apt: [
      'flatpak',
      'snap',
      'apt',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
    darwin: [
      'cask',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'pkg-darwin',
      'script',
      'binary',
    ],
    dnf: [
      'flatpak',
      'snap',
      'dnf',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
    freebsd: ['pkg', 'go', 'cargo', 'npm', 'gem', 'script'],
    linux: [
      'flatpak',
      'snap',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
    pacman: [
      'flatpak',
      'snap',
      'pacman',
      'brew',
      'yay',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
    ubuntu: [
      'snap',
      'flatpak',
      'apt',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'pip',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
    windows: [
      'choco',
      'scoop',
      'winget',
      'go',
      'cargo',
      'npm',
      'pipx',
      'gem',
      'script',
      'binary',
    ],
    zypper: [
      'flatpak',
      'snap',
      'zypper',
      'brew',
      'go',
      'cargo',
      'npm',
      'pipx',
      'gem',
      'appimage',
      'script',
      'binary',
    ],
  };
export const SOFTWARE_PACKAGE_COUNT = 1169;
export const POST_INSTALL_SCRIPTS: readonly string[] = [
  'atuin',
  'backrest',
  'cloudflared',
  'coolify',
  'cua-driver',
  'docker-desktop',
  'envchain',
  'firewall',
  'gcloud',
  'github-runners',
  'gitlab-runner',
  'gitomatic',
  'hishtory',
  'juicefs',
  'kasmvnc',
  'litellm-enroll',
  'mise',
  'netdata',
  'nexus-cache',
  'nginx',
  'ntfy',
  'nvidia-toolkit',
  'ollama',
  'plymouth',
  'postfix',
  'privoxy',
  'proxmox',
  'rclone',
  'rkhunter',
  'samba',
  'tor',
  'tpm2-keyring',
  'vim',
  'virtualbox',
  'vmware',
  'volta',
  'vscode',
  'warp',
  'wazuh',
  'workstation',
  'zfs-prep',
  'zsh-bootstrap',
];

const emptyArgs = z.strictObject({});

/** install_doctor_info — what install.doctor is, grounded in README.md + the catalog counts. */
const infoTool: McpTool = {
  name: 'install_doctor_info',
  description:
    'Describe Desktop Tools, the provisioning mechanism and the source catalog.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: (args: unknown): McpToolResult =>
    !emptyArgs.safeParse(args ?? {}).success
      ? { ok: false, code: -32602, message: 'This tool takes no arguments.' }
      : {
          ok: true,
          data: {
            name: 'install.doctor',
            tagline:
              'One command brings up any computer — and keeps it that way.',
            product:
              'Desktop Tools (evolving from the Install Doctor chezmoi-and-shell provisioner)',
            home: 'https://desktop.tools',
            repository: 'https://github.com/heymegabyte/install.doctor',
            installCommand: INSTALL_COMMAND,
            mechanism:
              'chezmoi + software.yml + the ZX installx installer; desktop apps install now, optional CLIs install the first time you run them.',
            softwarePackageCount: SOFTWARE_PACKAGE_COUNT,
            postInstallScriptCount: POST_INSTALL_SCRIPTS.length,
            installerPlatforms: Object.keys(INSTALLER_PREFERENCE),
            source: 'README.md + software.yml (install.doctor repo)',
            note: 'Read-only descriptor. This MCP never runs the bootstrap, never writes, and never provisions.',
          },
        },
};

/** list_software_groups — the real per-platform installerPreference ladders. */
const groupsTool: McpTool = {
  name: 'list_software_groups',
  description:
    'Report the software catalog installation order for a platform or for all platforms.',
  inputSchema: {
    type: 'object',
    properties: {
      platform: {
        type: 'string',
        description:
          'Optional platform key to filter to one ladder (for example "darwin" or "apt").',
        enum: Object.keys(INSTALLER_PREFERENCE),
      },
    },
    additionalProperties: false,
  },
  handler: (args: unknown): McpToolResult => {
    const parsed = z
      .strictObject({
        platform: z
          .enum(Object.keys(INSTALLER_PREFERENCE) as [string, ...string[]])
          .optional(),
      })
      .safeParse(args ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        code: -32602,
        message:
          'Invalid arguments: platform must be one of ' +
          Object.keys(INSTALLER_PREFERENCE).join(', '),
      };
    }
    const { platform } = parsed.data;
    if (platform) {
      return {
        ok: true,
        data: {
          platform,
          preferenceOrder: INSTALLER_PREFERENCE[platform],
          source: 'software.yml installerPreference',
        },
      };
    }
    return {
      ok: true,
      data: {
        platforms: Object.keys(INSTALLER_PREFERENCE),
        groups: INSTALLER_PREFERENCE,
        source: 'software.yml installerPreference',
        note:
          'Install-method precedence per OS, applied across the ' +
          SOFTWARE_PACKAGE_COUNT +
          '-entry softwarePackages catalog.',
      },
    };
  },
};

/** how_to_install — the exact curl one-liner the site publishes. */
const howToInstallTool: McpTool = {
  name: 'how_to_install',
  description:
    'Return the documented Bash launcher and review precautions. Never runs the command.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: (args: unknown): McpToolResult =>
    !emptyArgs.safeParse(args ?? {}).success
      ? { ok: false, code: -32602, message: 'This tool takes no arguments.' }
      : {
          ok: true,
          data: {
            command: INSTALL_COMMAND,
            shell: 'bash',
            platforms: 'Linux and macOS',
            launcherEndpoint: 'https://app.install.doctor/start',
            whatItDoes:
              'Fetches and runs the install.doctor bootstrap, which applies your chezmoi dotfiles and installs the configured desktop software; optional CLIs install the first time you run them.',
            safety:
              'Read the launcher and verify its origin before running it. This tool never provisions a machine.',
            source: 'docs/getting-started/faqs.md',
          },
        },
};

/** list_post_install_scripts — the real post-installx service-configuration scripts. */
const postInstallTool: McpTool = {
  name: 'list_post_install_scripts',
  description:
    'List the repository post-install hooks. Availability and execution depend on platform and policy.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: (args: unknown): McpToolResult =>
    !emptyArgs.safeParse(args ?? {}).success
      ? { ok: false, code: -32602, message: 'This tool takes no arguments.' }
      : {
          ok: true,
          data: {
            count: POST_INSTALL_SCRIPTS.length,
            scripts: POST_INSTALL_SCRIPTS,
            location: 'home/dot_local/bin/post-installx/',
            naming:
              'Each file is executable_post-<name>.sh in the repo; names here have that prefix and the .sh suffix stripped.',
            source: 'install.doctor repo (home/dot_local/bin/post-installx/)',
          },
        },
};

/** All read-only, public tools for the install.doctor MCP. */
export const INSTALL_DOCTOR_MCP_TOOLS: readonly McpTool[] = [
  infoTool,
  groupsTool,
  howToInstallTool,
  postInstallTool,
];

export function createInstallDoctorMcp() {
  return createMcpWorker({
    serverName: 'install.doctor',
    serverVersion: '0.1.0',
    description:
      'Read-only MCP for install.doctor — how the one-command chezmoi/software.yml provisioner works.',
    endpoint: MCP_ENDPOINT,
    instructions:
      'Read-only information about the install.doctor bootstrap (chezmoi + software.yml + ZX installx). Use these tools to learn what install.doctor is, the per-platform install-method ladders, the exact install command, and the post-install provisioning scripts. None of these tools run the bootstrap, write anything, or provision a host.',
    tools: INSTALL_DOCTOR_MCP_TOOLS,
  });
}
