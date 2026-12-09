// Names people type that aren't how stats.nba.com spells the player.
// alias -> the listed name (or names, when the alias fits two players). Accents, case, punctuation and suffixes don't matter on either side.
export const ALIASES = {
  // one-name stars
  "Kareem": "Kareem Abdul-Jabbar", "LeBron": "LeBron James", "Kobe": "Kobe Bryant", "Shaq": "Shaquille O'Neal",
  "Giannis": "Giannis Antetokounmpo", "Luka": "Luka Dončić", "Wemby": "Victor Wembanyama", "Shai": "Shai Gilgeous-Alexander",
  "Dikembe": "Dikembe Mutombo", "Dominique": "Dominique Wilkins", "Hakeem": "Hakeem Olajuwon", "Yao": "Yao Ming",
  "Wilt": "Wilt Chamberlain", "Dirk": "Dirk Nowitzki", "Kawhi": "Kawhi Leonard", "Manu": "Manu Ginobili",
  "Zion": "Zion Williamson", "Kyrie": "Kyrie Irving", "Magic": "Magic Johnson", "Melo": "Carmelo Anthony",
  "Sheed": "Rasheed Wallace", "Penny": "Anfernee Hardaway",
  // initials and nicknames
  "KD": "Kevin Durant", "SGA": "Shai Gilgeous-Alexander", "CP3": "Chris Paul", "MPJ": "Michael Porter Jr.",
  "KAT": "Karl-Anthony Towns", "KCP": "Kentavious Caldwell-Pope", "PG13": "Paul George", "TMac": "Tracy McGrady", "T Mac": "Tracy McGrady",
  "DWade": "Dwyane Wade", "D Wade": "Dwyane Wade", "D Rose": "Derrick Rose", "DRose": "Derrick Rose", "AI": "Allen Iverson",
  "Dr J": "Julius Erving", "Doctor J": "Julius Erving", "The Big O": "Oscar Robertson", "Big O": "Oscar Robertson",
  "Penny Hardaway": "Anfernee Hardaway", "Tiny Archibald": "Nate Archibald", "Pistol Pete": "Pete Maravich",
  "Pistol Pete Maravich": "Pete Maravich", "Clyde Frazier": "Walt Frazier", "Clyde the Glide": "Clyde Drexler",
  "Earl the Pearl": "Earl Monroe", "Earl the Pearl Monroe": "Earl Monroe", "Big Baby Davis": "Glen Davis", "Big Baby": "Glen Davis",
  "Boobie Gibson": "Daniel Gibson", "Fat Lever": "Lafayette Lever", "Rip Hamilton": "Richard Hamilton", "Z Bo": "Zach Randolph", "ZBo": "Zach Randolph",
  "Big Z": "Zydrunas Ilgauskas", "Time Lord": "Robert Williams III", "Timelord": "Robert Williams III", "Skip to My Lou": "Rafer Alston",
  "Stevie Franchise": "Steve Francis", "Cornbread Maxwell": "Cedric Maxwell", "Deuce McBride": "Miles McBride",
  "Downtown Freddie Brown": "Fred Brown", "Downtown Fred Brown": "Fred Brown", "Nene Hilario": "Nene", "The Admiral": "David Robinson",
  "The Mailman": "Karl Malone", "The Worm": "Dennis Rodman", "Big Ticket": "Kevin Garnett", "KG": "Kevin Garnett",
  "Hondo Havlicek": "John Havlicek", "Chocolate Thunder": "Darryl Dawkins", "Iceman": "George Gervin", "The Iceman": "George Gervin",
  "Agent Zero": "Gilbert Arenas", "Birdman": "Chris Andersen", "Birdman Andersen": "Chris Andersen", "Swaggy P": "Nick Young",
  "Boogie Cousins": "DeMarcus Cousins", "Boogie": "DeMarcus Cousins", "White Chocolate": "Jason Williams", "Dolph": "Dolph Schayes",
  "Plastic Man": "Stacey Augmon", "Wah Wah Jones": "Wallace Jones",
  "Ant Edwards": "Anthony Edwards", "Moose Monroe": "Greg Monroe", "Big Dog Robinson": "Glenn Robinson", "Grandmama": "Larry Johnson",
  // name changes and other spellings
  "Ron Artest": "Metta World Peace", "Metta Sandiford-Artest": "Metta World Peace", "Lew Alcindor": "Kareem Abdul-Jabbar",
  "Enes Kanter": "Enes Freedom", "Enes Kanter Freedom": "Enes Freedom", "Chris Jackson": "Mahmoud Abdul-Rauf", "Keith Wilkes": "Jamaal Wilkes",
  "Akeem Olajuwon": "Hakeem Olajuwon", "Lloyd Free": "World Free", "World B Free": "World Free", "Brian Williams": "Bison Dele",
  "Herb Jones": "Herbert Jones", "Moe Harkless": "Maurice Harkless", "Ishmael Smith": "Ish Smith", "Nahshon Hyland": "Bones Hyland",
  "Eric Floyd": "Sleepy Floyd", "Walter Ray Allen": "Ray Allen", "Predrag Stojakovic": "Peja Stojakovic", "Alexandre Sarr": "Alex Sarr",
  "Mohamed Bamba": "Mo Bamba", "Guillermo Hernangomez": "Willy Hernangomez", "Sun Yue": "Sun Sun", "Cliff Robinson": ["Clifford Robinson", "Cliff T. Robinson"], "Earvin Johnson": "Magic Johnson",
  "Anthony Webb": "Spud Webb", "Tyrone Bogues": "Muggsy Bogues", "Jerome Richardson": "Pooh Richardson", "Ferdinand Alcindor": "Kareem Abdul-Jabbar",
  "Nic Batum": "Nicolas Batum", "Bill Hosket": "Wilmer Hosket", "Steve Smith": "Steven Smith",
};

// First names treated as the same when the last name matches and only one player fits.
export const FIRST_NAMES = [
  "mike michael micheal", "dan daniel danny", "rob robert bob bobby robbie", "bill billy will william willie",
  "jim jimmy james", "joe joey joseph", "tom tommy thomas", "dave david", "steve steven stephen steph", "chris christopher",
  "matt matthew", "nick nicholas nicolas nic nik", "tony anthony ant", "ed eddie edward", "ken kenny kenneth kenyon",
  "rick ricky richard rich dick richie", "ron ronnie ronald", "don donnie donald", "greg gregory", "jeff jeffrey",
  "charlie charles chuck", "sam sammy samuel", "pat patrick patty", "pete peter", "larry lawrence", "fred freddie frederick",
  "cam cameron", "lou louis", "vince vincent", "mo maurice mohamed moe", "alex alexander alexandre", "ben benjamin",
  "jon jonathan john johnny", "drew andrew andy", "zach zachary zack", "josh joshua", "herb herbert", "ray raymond",
  "walt walter", "nate nathan nathaniel", "tim timothy timmy", "gerry gerald jerry", "cliff clifford", "phil philip phillip",
  "al allen albert", "art arthur", "hal harold", "jake jacob", "ty tyrone tyler", "terry terrence terrance", "reggie reginald",
  "stan stanley", "marv marvin", "vern vernon", "les leslie", "doug douglas", "theo theodore ted", "max maxwell", "gus augustus",
].map((g) => g.split(" "));
