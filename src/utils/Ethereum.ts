import { getAddress } from 'ethers6';

export const convertDecimalToAddress = (num: bigint) => {
  return num === 4543560n ? getAddress('0x0000000000000000000000000000000000455448') : getAddress(BigInt(num).toString(16));
};
