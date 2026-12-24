import type { MetadataRoute } from "next";
import { appDescription, appFullName, appName } from "@/lib/site";

/** Makes the app installable, and puts it in the share menu of Android phones. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: appFullName,
    short_name: appName,
    description: appDescription,
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f8f9fb",
    theme_color: "#f8f9fb",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: {
      action: "/share",
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url" },
    } as unknown as MetadataRoute.Manifest["share_target"],
  };
}
