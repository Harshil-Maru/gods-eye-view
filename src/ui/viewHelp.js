/**
 * What the buttons and words of each view mean, in plain sentences.
 * The names are written as the buttons show them, without their capitals.
 * @module ui/viewHelp
 */
export const VIEW_HELP = Object.freeze({
  missions: [
    ['A name in the list', 'Shows the launch place and the path of the rocket'],
  ],
  contacts: [
    ['Cockpit', 'Fly along with the plane. The way out is at the top'],
    ['Search nearby sites', 'Looks for airports and military sites here'],
    ['Focus', 'Moves the camera to the chosen plane or ship'],
    ['Previous, Next', 'Goes to another plane or ship nearby'],
  ],
  cameras: [
    ['Nearest', 'Opens the camera closest to where you look'],
    ['Focus', 'Moves the globe to the camera'],
    ['Coverage', 'Draws the area that each camera sees'],
    ['Auto hop', 'Goes to another camera by itself every 18 seconds'],
    ['Projection', 'Lays the picture of the camera on the map'],
    ['Adjust', 'Corrects the direction if the picture does not fit the map'],
    ['HDG, PITCH, FOV', 'Direction, tilt and width of the view'],
    ['Range, HGT', 'How far the camera sees and how high it hangs'],
  ],
  street: [
    ['Providers', 'Who took the photos'],
    ['360°, Flat', 'Photos to look around in, or normal photos'],
    ['Since', 'Hides photos that are older'],
  ],
  photos: [
    ['Select box', 'Drag a box on the globe around the area you want'],
    ['Use view', 'Takes the area that you see now. Zoom in first'],
    ['VS basemap', 'Compares the new photo with the normal map'],
    ['A / B', 'Compares the photos of two days'],
    ['Opacity', 'How much of the map shines through the photo'],
    ['Export', 'Saves the photo as a file'],
  ],
  radio: [
    ['The scale', 'Drag it to change the station, like an old radio'],
    ['Local RTL-SDR', 'For your own USB radio receiver, if you have one'],
    ['ADS-B', 'The receiver listens to planes instead of radio stations'],
    ['Gain', 'How strongly the receiver amplifies. Auto is fine'],
  ],
  voice: [
    ['Microphone', 'Starts or ends the conversation'],
    ['STD, Free', 'Which voice service is used, and what it costs'],
  ],
  style: [
    ['CRT', 'Like an old green screen'],
    ['NVG', 'Like night vision goggles'],
    ['FLIR', 'Like a heat camera'],
    ['Anime, Noir, Snow', 'Drawn, black and white, or snowy'],
    ['Google 3D', 'Cities with 3D buildings. Needs a key'],
    ['OSM', 'Street map of OpenStreetMap'],
  ],
  display: [
    ['Detect', 'Frames and names around planes, ships and satellites'],
    ['3D', 'Planes as 3D models when you are close'],
    ['Scope', 'Shows the map in a round window'],
    ['Draw', 'Click points on the map, press Enter to finish'],
    ['Celestial', 'Names of stars and constellations'],
    ['Bloom', 'Bright things glow'],
    ['Sharpen', 'Makes the picture crisper'],
  ],
  scenes: [
    ['New', 'Starts an empty scene. DEL deletes the chosen one'],
    ['Capture shot', 'Adds what you see now to the scene'],
    ['Update shot', 'Replaces the chosen shot with what you see now'],
    ['Start, Stop, Next', 'Plays the shots one after the other'],
    ['Export, Import', 'Saves scenes as a file, or opens one'],
    ['Run log', 'Downloads a list of what was played'],
  ],
});
