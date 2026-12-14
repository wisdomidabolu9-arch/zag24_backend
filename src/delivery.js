export const ZONES = [
  ['ekosodin', 'Ekosodin', 300], ['bdpa', 'BDPA', 300], ['ugbowo', 'Ugbowo', 300], ['uniben', 'UNIBEN Ugbowo Campus', 300],
  ['near', 'Close to Ekosodin (not inside it)', 500], ['far', 'Other areas, further out', 800],
];
export const deliveryFee = (id) => ZONES.find((z) => z[0] === id)?.[2];
