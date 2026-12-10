//! Rules for MCP tools shared with apps/cloud: how they are named for the model and judged.

use crate::permissions::{effect_from_hints, Effect, ToolHints};

/// `mcp_<server>_<tool>`, within the 64 characters and the character set providers accept. Same as
/// `mcpToolName` in apps/cloud/src/harness/agent.ts.
pub fn mcp_tool_name(server: &str, tool: &str) -> String {
    format!("mcp_{server}_{tool}")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect()
}

/// Where a server runs, which changes what its reads mean.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ServerKind {
    /// A program on this computer (stdio). It can read anything the person can.
    Local,
    /// Reached over the network.
    Remote,
}

/// Decision (product, user 2026-12-10): a local server's reads may touch the person's files, so they
/// count as `private` and always ask. Remote servers follow their hints, as in the cloud.
pub fn effect_for(hints: &ToolHints, kind: ServerKind) -> Effect {
    match (effect_from_hints(hints), kind) {
        (Effect::Read, ServerKind::Local) => Effect::Private,
        (effect, _) => effect,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_match_cloud() {
        assert_eq!(
            mcp_tool_name("my server", "do.thing"),
            "mcp_my_server_do_thing"
        );
        assert_eq!(mcp_tool_name("s", &"x".repeat(100)).len(), 64);
    }

    #[test]
    fn local_reads_are_private() {
        let read = ToolHints {
            read_only_hint: Some(true),
            ..Default::default()
        };
        assert_eq!(effect_for(&read, ServerKind::Local), Effect::Private);
        assert_eq!(effect_for(&read, ServerKind::Remote), Effect::Read);
        assert_eq!(
            effect_for(&ToolHints::default(), ServerKind::Local),
            Effect::Outbound
        );
    }
}
