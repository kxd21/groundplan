/**
 * How to bring the saved `.lp5` profile into the Loupedeck app (6.x): the
 * Main Profile menu at the top, Import profile at its foot, a file picker.
 * Double-clicking an .lp5 does nothing, so the steps go through that menu.
 */
export function LoupedeckSteps({ appName, files }: { appName: string; files: string[] }) {
  const names = files.map((file, index) => (
    <span key={file}>
      {index > 0 ? ' or ' : ''}
      <b>{file}</b>
    </span>
  ));
  return (
    <ol className="loupedeck-steps">
      <li>
        In the Loupedeck app, click <b>Main Profile</b> at the top.
      </li>
      <li>
        Click <b>Import profile</b> at the bottom of the list.
      </li>
      <li>
        Pick {names} from Downloads{files.length > 1 ? ' (the one for your device)' : ''}.
      </li>
      <li>
        Turn on <b>Adapt to App</b>. The {appName} keys now come up with {appName}.
      </li>
    </ol>
  );
}
