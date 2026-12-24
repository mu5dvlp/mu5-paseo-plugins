import { createRoot } from "react-dom/client";
import { Text, View } from "react-native";
import { PermissionPreview } from "../../client/PermissionPreview";
import { MOCKING } from "./mockShell.mjs";
import { SAMPLES } from "./samples.mjs";
import { CONTENT_MAX_WIDTH, THEMES, WIDTHS } from "./theme.mjs";

const { theme: themeName, width: widthName, ids, captions } = window.__PP_CASE;
const theme = THEMES[themeName];
const size = WIDTHS[widthName];
const c = theme.colors;
const MONO = "monospace";

// ここから下の StandInPermissionCard はプラグインの一部ではない。
// Paseo 標準の許可カードの「代役」で、実際の読み方の状況をスクリーンショットに再現するためだけのもの。
function StandInPermissionCard({ command }) {
  const button = { borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 6 };
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 8,
        backgroundColor: c.surface1,
        padding: 12,
        marginBottom: 8,
        gap: 8,
      }}
    >
      <Text style={{ color: c.foreground, fontSize: 14, fontWeight: "600" }}>Bash</Text>
      <Text numberOfLines={1} style={{ color: c.foreground, fontFamily: MONO, fontSize: 12 }}>
        $ {command}
      </Text>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
        <View style={button}>
          <Text style={{ color: c.foregroundMuted, fontSize: 14 }}>拒否</Text>
        </View>
        <View style={[button, { backgroundColor: c.surface2 }]}>
          <Text style={{ color: c.foreground, fontSize: 14 }}>承認</Text>
        </View>
      </View>
    </View>
  );
}

function Case({ sample }) {
  return (
    <View style={{ paddingVertical: 12 }}>
      {captions ? (
        <Text style={{ color: c.foregroundMuted, fontSize: 11, fontFamily: MONO, marginBottom: 4 }}>
          ▼ {sample.id}{sample.mock && MOCKING ? " (mock)" : ""}
        </Text>
      ) : null}
      <View testID={`card-${sample.id}`}>
        <PermissionPreview theme={theme} layout={{ compact: size.compact }} agentId={sample.id} />
      </View>
      {sample.commands.map((command, i) => (
        <StandInPermissionCard key={i} command={command} />
      ))}
    </View>
  );
}

function Page() {
  return (
    <View style={{ width: size.width, backgroundColor: c.surface0, paddingHorizontal: size.gutter }}>
      <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" }}>
        {ids.map((id) => (
          <Case key={id} sample={SAMPLES.find((s) => s.id === id)} />
        ))}
      </View>
    </View>
  );
}

document.body.style.backgroundColor = c.surface0;
createRoot(document.getElementById("root")).render(<Page />);
