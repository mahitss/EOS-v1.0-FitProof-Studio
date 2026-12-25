import { ImageResponse } from "next/og";
import type { ReactElement } from "react";

// 1200×630 social preview card rendered locally with next/og (bundled,
// zero new dependencies). No remote fonts or images are fetched at build time:
// next/og uses its bundled local font and these CSS shapes only.
export const SOCIAL_CARD_ALT =
  "FitProof Studio — Client EXIF Strip · Go SSE Gateway · Audit-Ready Exports";
export const SOCIAL_CARD_SIZE = { width: 1200, height: 630 } as const;
export const SOCIAL_CARD_CONTENT_TYPE = "image/png";

const INK = "#0c0c0b";
const INK_2 = "#131311";
const PAPER = "#f2eee3";
const ACID = "#d7ff45";
const CORAL = "#ff6b4a";

// Generic system stack; no custom font files are loaded.
const FONT_STACK = "sans-serif";

function socialCardElement(): ReactElement {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        overflow: "hidden",
        backgroundColor: INK,
        color: PAPER,
        padding: "58px 68px 46px 68px",
        fontFamily: FONT_STACK,
      }}
    >
      {/* Top acid accent bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 1200,
          height: 8,
          display: "flex",
          backgroundColor: ACID,
        }}
      />
      {/* Decorative rings + dot, drawn with CSS only (no image fetches) */}
      <div
        style={{
          position: "absolute",
          top: -150,
          right: -130,
          width: 460,
          height: 460,
          display: "flex",
          borderRadius: 9999,
          border: "2px solid rgba(215,255,69,0.16)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 110,
          right: -30,
          width: 270,
          height: 270,
          display: "flex",
          borderRadius: 9999,
          border: "2px solid rgba(242,238,227,0.10)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 246,
          right: 92,
          width: 18,
          height: 18,
          display: "flex",
          borderRadius: 9999,
          backgroundColor: CORAL,
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: -170,
          left: -120,
          width: 420,
          height: 420,
          display: "flex",
          borderRadius: 9999,
          backgroundColor: "rgba(215,255,69,0.05)",
        }}
      />

      {/* Header row */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              width: 58,
              height: 58,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 15,
              backgroundColor: INK_2,
              border: "2px solid rgba(215,255,69,0.55)",
              marginRight: 18,
            }}
          >
            <div
              style={{
                width: 31,
                height: 31,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 9999,
                border: `4px solid ${ACID}`,
              }}
            >
              <div
                style={{
                  width: 10,
                  height: 10,
                  display: "flex",
                  borderRadius: 9999,
                  backgroundColor: ACID,
                }}
              />
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontSize: 24,
                letterSpacing: 5,
                color: PAPER,
              }}
            >
              FITPROOF STUDIO
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 4,
                fontSize: 15,
                letterSpacing: 3,
                color: "rgba(242,238,227,0.48)",
              }}
            >
              TRY-ON COMMERCE · BROWSER PRE-FLIGHT
            </div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            padding: "10px 18px",
            borderRadius: 9999,
            border: "1px solid rgba(242,238,227,0.18)",
            backgroundColor: "rgba(242,238,227,0.04)",
            fontSize: 15,
            letterSpacing: 2.6,
            color: "rgba(242,238,227,0.62)",
          }}
        >
          HACKTHEFASHION GLOBAL &apos;26
        </div>
      </div>

      {/* Main title + required feature line */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          marginTop: 8,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            fontSize: 126,
            lineHeight: 1,
            letterSpacing: -4,
          }}
        >
          <div style={{ display: "flex", color: PAPER }}>FitProof</div>
          <div style={{ display: "flex", color: ACID, marginLeft: 20 }}>
            Studio
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            marginTop: 28,
            padding: "13px 24px",
            borderRadius: 12,
            border: "1px solid rgba(215,255,69,0.42)",
            backgroundColor: "rgba(215,255,69,0.08)",
            fontSize: 29,
            letterSpacing: 0.2,
            color: ACID,
          }}
        >
          <div
            style={{
              display: "flex",
              width: 11,
              height: 11,
              borderRadius: 9999,
              backgroundColor: ACID,
              marginRight: 16,
            }}
          />
          Client EXIF Strip · Go SSE Gateway · Audit-Ready Exports
        </div>
      </div>

      {/* Footer row */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 20,
          borderTop: "1px solid rgba(242,238,227,0.16)",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 17,
            letterSpacing: 2.6,
            color: "rgba(242,238,227,0.55)",
          }}
        >
          PHOTOS PRE-FLIGHT IN YOUR BROWSER · SHARED IN YOUR TAB
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              display: "flex",
              width: 9,
              height: 9,
              borderRadius: 9999,
              backgroundColor: ACID,
              marginRight: 10,
            }}
          />
          <div
            style={{
              display: "flex",
              fontSize: 17,
              letterSpacing: 2.6,
              color: "rgba(242,238,227,0.55)",
            }}
          >
            DEMO + LIVE MODES
          </div>
        </div>
      </div>
    </div>
  );
}

export function renderSocialCard(): ImageResponse {
  return new ImageResponse(socialCardElement(), {
    width: SOCIAL_CARD_SIZE.width,
    height: SOCIAL_CARD_SIZE.height,
  });
}
