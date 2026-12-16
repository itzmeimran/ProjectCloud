import { registerRootComponent } from "expo";
import React, { useState } from "react";
import { View, Text, Button, FlatList } from "react-native";
import { ImageStage } from "../src/media/ImageStage";
import { LocalPlayer } from "../src/media/LocalPlayer";
import { GalleryThumbnail } from "../src/media/GalleryThumbnail";
import { makeEntry } from "../src/library/model";
const owner = "00000000-0000-4000-8000-000000000001";
const assets = [
  require("../src/assets/alpine.png"),
  require("../src/assets/dunes.png"),
];
const entries = Array.from({ length: 1000 }, (_, i) => ({
  ...makeEntry("Photo " + i, "image", null),
  id: String(i),
  sourceId: i % 2 ? "dunes" : "alpine",
}));
function Screen() {
  const [mode, change] = useState("Image");
  const [index, show] = useState(0);
  return (
    <View style={{ flex: 1, paddingTop: 60, backgroundColor: "#eee" }}>
      <View style={{ flexDirection: "row" }}>
        {["Image", "Gallery", "Audio", "Video"].map((t) => (
          <Button key={t} title={t} onPress={() => change(t)} />
        ))}
      </View>
      {mode === "Image" ? (
        <ImageStage
          name={"Photo " + index}
          source={assets[index % 2]}
          file={String(index)}
          version="1"
          owner={owner}
          step={(n) => show((i) => Math.max(0, i + n))}
        />
      ) : mode === "Gallery" ? (
        <FlatList
          numColumns={3}
          data={entries}
          windowSize={5}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) => (
            <View style={{ width: "33%", height: 132 }}>
              <View style={{ flex: 1 }}>
                <GalleryThumbnail
                  owner={owner}
                  file={item}
                  edge={128}
                  icon={<Text>Loading</Text>}
                />
              </View>
              <Text>{item.name}</Text>
            </View>
          )}
        />
      ) : (
        <LocalPlayer
          key={mode}
          file={{
            ...makeEntry("Sample", mode.toLowerCase(), null),
            sourceId: mode === "Audio" ? "voice" : "motion",
          }}
        />
      )}
    </View>
  );
}
registerRootComponent(Screen);
