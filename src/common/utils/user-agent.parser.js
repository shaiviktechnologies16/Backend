function detectBrowser(userAgent) {
  const match = userAgent.match(/(edg|edge|opr|opera|chrome|firefox|safari)[/\s]([\d.]+)/i);

  if (!match) return "Unknown";

  const browserNames = {
    edg: "Edge",
    edge: "Edge",
    opr: "Opera",
    opera: "Opera",
    chrome: "Chrome",
    firefox: "Firefox",
    safari: "Safari",
  };

  return `${browserNames[match[1].toLowerCase()]} ${match[2]}`;
}

function detectDevice(userAgent) {
  if (/iPad|Tablet/i.test(userAgent)) return "Tablet";
  if (/Mobile|iPhone|Android/i.test(userAgent)) return "Mobile";
  return "Desktop";
}

function detectOS(userAgent) {
  const systems = [
    [/Windows NT 10/i, "Windows 10/11"],
    [/Windows NT 6\.3/i, "Windows 8.1"],
    [/Windows NT 6\.2/i, "Windows 8"],
    [/Windows NT 6\.1/i, "Windows 7"],
    [/Android\s([\d.]+)/i, "Android"],
    [/(?:iPhone|iPad|iPod).*OS\s([\d_]+)/i, "iOS"],
    [/Mac OS X\s([\d_]+)/i, "macOS"],
    [/Linux/i, "Linux"],
  ];

  for (const [pattern, name] of systems) {
    const match = userAgent.match(pattern);
    if (match) return match[1] ? `${name} ${match[1].replaceAll("_", ".")}` : name;
  }

  return "Unknown";
}

export function parseUserAgent(userAgent) {
  if (!userAgent) {
    return {
      browser: "Unknown",
      device: "Unknown",
      os: "Unknown",
    };
  }

  return {
    browser: detectBrowser(userAgent),
    device: detectDevice(userAgent),
    os: detectOS(userAgent),
  };
}
