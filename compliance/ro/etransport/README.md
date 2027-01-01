# e-Transport RO

Keeps the declarations of goods carried by road, with the UIT code of each.
It needs **Partners and products**.

**It does not talk to ANAF.** The code is obtained in SPV and written here; the
extension never gives one.

1. **New Declaration**: the day, the purpose, the trading partner, the vehicle, the driver,
   where from, where to, and the goods, each by its SKU or in words. The total weight is added up from the lines.
2. Declare the transport in SPV and take the UIT from there.
3. **UIT**: write the code on the declaration. Check it twice: it travels with the
   goods and is checked on the road.
4. **Mark completed** once the goods arrived, or **Cancel** if they did not leave.
