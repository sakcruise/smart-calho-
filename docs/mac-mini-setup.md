# Mac mini as the family hub

The Mac mini runs the wall calendar full-screen and the Home Box (Home Assistant, voice, Eufy doorbell and cameras).

On a Mac, Docker Desktop hides its containers behind a private network and can't use USB sound devices. That's why camera pictures, live view and the USB speakerphone don't work there. The fix is to run the Home Box in a small **Linux virtual machine** on the Mac mini, joined straight to your home network. It is then the same set-up as the Linux mini PC, and the same one-command installer works.

Allow about 45 minutes. You need the Mac mini on the same network as the Eufy HomeBase or doorbell, ideally by Ethernet cable.

## 1. Keep the Mac mini always on

1. **System Settings → Energy** (or *Energy Saver*): turn on **Prevent automatic sleeping when the display is off**, **Wake for network access** and **Start up automatically after a power failure**.
2. **System Settings → Lock Screen**: set *Turn display off* to **Never** (the app dims itself at night).
3. **System Settings → Users & Groups → Automatically log in as**: pick the account that will run the wall. (Not available while FileVault is on; then you type the password once after a power cut.)

## 2. Make the Home Box virtual machine

1. Install **UTM** from <https://mac.getutm.app> (free).
2. Download **Ubuntu Server 24.04 LTS**: the **ARM64** version for an Apple-chip Mac mini (M1 or later), the normal **AMD64** version for an Intel one.
3. In UTM: **Create a New Virtual Machine → Virtualize → Linux**.
   - **Leave "Use Apple Virtualization" off.** The other engine (QEMU) is the one that can pass the USB speakerphone through.
   - Boot image: the Ubuntu file you downloaded.
   - Memory **4096 MB**, CPU cores **2** (more is fine), storage **40 GB**.
   - Name it **Home Box** (exactly; the link script looks for that name).
4. Before starting it, open its **settings → Network**: set *Network Mode* to **Bridged (Advanced)** and *Bridged Interface* to the Mac's Ethernet (or Wi-Fi) connection. This is the step that lets the Home Box talk to the cameras.
5. Start it and install Ubuntu with the defaults, except:
   - **Your server's name:** `homebox`
   - **Your username:** `family` (any name works; use yours in the commands below)
   - Tick **Install OpenSSH server**.
6. When it says *Reboot now*, eject the Ubuntu image in UTM (CD icon → Clear) and let it restart.

## 3. Install the Home Box inside it

1. On the Mac, open **Terminal** and connect to the virtual machine:

   ```
   ssh family@homebox.local
   ```

   (If `homebox.local` isn't found, use the address shown on the virtual machine's screen after it starts, like `192.168.1.40`.)
2. In the app on your phone: **Parents → Voice → Home Box → Pair a Home Box**, and copy the one-line command.
3. Paste it into the Terminal window that is connected to the virtual machine. It installs Docker by itself (asks for the virtual machine's password once), then Home Assistant and the voice engines, pairs with your family and says **All set**.
4. Then connect Eufy, still in the same window:

   ```
   curl -fsSL https://smart-calho.vercel.app/home-box/connect-eufy.sh | bash
   ```

   Use your **second** Eufy account, as before.
5. Type `exit` to leave the virtual machine.

## 4. Link the Mac to the Home Box

In a normal Terminal window on the Mac:

```
curl -fsSL https://smart-calho.vercel.app/home-box/mac-link.sh | bash -s -- family@homebox.local
```

It:
- stops the old Home Box in Docker Desktop on the Mac, so only one answers;
- makes `http://localhost:8123` on the Mac open the Home Box in the virtual machine, all the time (the wall app's doorbell pop-up loads the camera picture from there);
- starts the virtual machine by itself whenever the Mac signs in.

You can then quit Docker Desktop and stop it opening at login; the Mac no longer needs it.

## 5. Open the calendar full-screen at sign-in

1. Install **Google Chrome**, open your app address and sign in once with the parent account.
2. Open **Script Editor**, paste this, and **File → Export…** as an **Application** named *Family Calendar* in Applications:

   ```applescript
   do shell script "open -na 'Google Chrome' --args --kiosk --noerrdialogs --disable-session-crashed-bubble --autoplay-policy=no-user-gesture-required https://smart-calho.vercel.app"
   ```

3. **System Settings → General → Login Items → +** and add *Family Calendar*.
4. To get out of full screen for maintenance: **⌘ Q**.

## 6. Check it all works

- In the app: **Parents → Voice → Test doorbell**. The pop-up should appear on the wall.
- Press the real doorbell. The pop-up should now show the **camera picture**, not just "Someone's at the door".
- Open `http://localhost:8123` on the Mac → **Settings → Devices & services → Eufy SDK**: the doorbell and both cameras are listed; open one to see its live view.
- **Parents → System health** shows the wall screen as seen in the last few minutes.

## 7. USB speakerphone (wake word)

Plug the speakerphone into the Mac mini, then in UTM's toolbar click the **USB** icon and choose it, so the virtual machine gets it (UTM remembers this). Saying the wake word to it needs one more piece, a voice satellite in the Home Box, which is the next thing to build. Until then, use the mic button in the app.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `homebox.local` not found | Use the virtual machine's address instead (shown on its screen, or run `ip -4 addr` in it). Best: give it a fixed address in your router. |
| Doorbell pop-up has no picture | Run the Mac link again (step 4). Check `http://localhost:8123` opens on the Mac. |
| Cameras list but live view stays black | The virtual machine isn't bridged: check step 2.4, and that the Mac and the Eufy HomeBase are on the same network. |
| After a power cut nothing comes back | Check step 1 (start after power failure, automatic login). The virtual machine and calendar start at sign-in. |
| `permission denied` from Docker inside the virtual machine | Restart it once (`sudo reboot`); the installer added you to the docker group. |
