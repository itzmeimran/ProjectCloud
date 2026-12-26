import React, { useRef, useState } from "react";
import { View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { requireOptionalNativeModule } from "expo";
import { Camera, X } from "lucide-react-native";
import { Action, Label, Sheet } from "../ui";
import { shortCode } from "../services/recipientCode";

export function MyCode({ code, close }: { code: string; close: () => void }) {
  return (
    <Sheet title="My recipient code" close={close} dense>
      <View style={{ alignSelf: "center", backgroundColor: "white", padding: 20, borderRadius: 16 }}>
        <QRCode value={"projectcloud:recipient:" + code} size={190} />
      </View>
      <Label strong center>
        {code}
      </Label>
      <Label muted center size={13}>
        Scan this code from Share in ProjectCloud.
      </Label>
    </Sheet>
  );
}

export function ScanCode({ add, close }: { add: (code: string) => void; close: () => void }) {
  if (!requireOptionalNativeModule("ExpoCamera"))
    return <Action plain icon={X} title="Scanner needs an updated app. Enter code" onPress={close} />;
  return <Scanner add={add} close={close} />;
}
function Scanner({ add, close }: { add: (code: string) => void; close: () => void }) {
  // Older installed builds can still use manual entry without loading the missing native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { CameraView, useCameraPermissions } = require("expo-camera") as typeof import("expo-camera");
  const [permission, request] = useCameraPermissions();
  const [invalid, setInvalid] = useState(false);
  const scanned = useRef(false);
  return (
    <View style={{ gap: 8 }}>
      {permission?.granted ? (
        <View style={{ height: 220, overflow: "hidden", borderRadius: 16 }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              const code = shortCode(data.replace(/^projectcloud:recipient:/, ""));
              if (!code) return setInvalid(true);
              if (!scanned.current) {
                scanned.current = true;
                add(code);
              }
            }}
          />
        </View>
      ) : permission?.canAskAgain === false ? (
        <Label muted>Enable camera access in Settings or enter the code manually.</Label>
      ) : (
        <Action outline icon={Camera} title="Allow camera access" onPress={() => void request()} />
      )}
      {invalid && <Label muted>Scan a ProjectCloud recipient code.</Label>}
      <Action plain small icon={X} title="Close scanner" onPress={close} />
    </View>
  );
}
