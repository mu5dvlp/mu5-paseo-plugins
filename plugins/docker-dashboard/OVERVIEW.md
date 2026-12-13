Docker Dashboard lists the Docker Compose projects and containers on the daemon machine and lets you control them from Paseo.

A Docker row at the top of the sidebar shows the number of running containers and opens the dashboard. The Containers tab groups containers by Compose project, running projects first, with a final group for containers that do not belong to a project. Each project and each container has start, stop, and restart buttons, and stop and restart ask for confirmation. A container's logs open in a dialog with the last 100 to 2000 lines. Tabs for images, volumes, and networks are read-only. You can search every tab. The interface is in Japanese.

A Docker panel is also available in each workspace. It lists the same containers and puts the Compose projects whose folder matches or contains the workspace folder first, marked as this workspace.

## Setup

Docker must be installed and running on the daemon machine. If the daemon cannot find the docker command on its PATH, it tries common install locations, or you can set the path in the plugin settings.

## Settings

- Docker path: the docker executable. Empty means auto-detect.
- Refresh interval: seconds between automatic refreshes while the screen or panel is open. The default is 5, and 0 turns it off.

## Limits

The plugin only starts, stops, and restarts containers and Compose projects, and reads lists and logs. It never removes anything, never runs `compose down`, and does not open shells. It talks to the Docker daemon on the machine where Paseo's daemon runs, through the docker command line.
